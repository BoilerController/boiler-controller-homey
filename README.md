# Boiler Controller – Homey App

Homey integration for the **Powerbaas Boiler Controller** — a local Wi-Fi device that controls a domestic boiler via a 0–10 V analogue output or SSR (Solid State Relay). It turns your electric boiler into a water battery: store surplus solar energy as hot water instead of exporting it to the grid.

## Features

| | |
|---|---|
| 🌡 **Monitor** | Real-time boiler power (W), water temperature (°C), total energy (kWh) |
| 🎚 **Control** | 0–100 % heating slider directly on the device tile |
| 🔄 **Modes** | Off (0 %), On (100 %), Manual (slider) |
| ⚡ **Flow actions** | "Set heating power in watts" for solar-surplus automation |
| 🔧 **Maintenance** | Reboot, start/stop automatic power calibration |
| ⏱ **Polling** | Configurable status poll interval (5–300 s) |

## Requirements

- **Homey Pro** (local network required — Homey Cloud/Bridge not supported)
- Powerbaas Boiler Controller with firmware v1+

## Getting started

1. Install Homey CLI and run `homey app install` from this folder, **or** publish to the Homey App Store.
2. In the Homey app go to **Devices → Add device → Boiler Controller**.
3. Enter the local IP address or hostname of your device (e.g. `192.168.1.100` or `pb-bc-1234.local`).
4. Homey connects, verifies the device, and adds it.

> **Tip:** Assign a static DHCP lease to your Boiler Controller so the IP address never changes.

## Solar-surplus automation (example Flow)

```
WHEN   P1 meter "net power" changes
AND    Net power < -200 W  (exporting surplus)
THEN   Boiler Controller → Set heating power  [variable: abs(net_power) W]
```

The Boiler Controller translates watts → percentage using its onboard calibration curve.

## Device capabilities

| Capability | Type | Description |
|---|---|---|
| `measure_power` | W | Current boiler power draw |
| `measure_temperature` | °C | Boiler water temperature |
| `meter_power` | kWh | Cumulative energy used |
| `heating_percentage` | % | Current heating level (setable) |
| `control_mode` | enum | Off / On / Manual (setable) |
| `button.reboot` | maintenance | Reboot the device |
| `button.calibrate` | maintenance | Start power-calibration run |
| `button.calibrate_stop` | maintenance | Abort calibration |

## Flow action cards

| Card | Args | Description |
|---|---|---|
| Set heating power | device, watts (0–3500) | Set target power; device converts to % via calibration curve |

## Development

```bash
npm install          # install dev dependencies (homey types)
homey app run        # run on a paired Homey for live debugging
homey app validate   # validate app.json
```

## Project structure

```
├── app.js                              Main app entry point
├── app.json                            Homey app manifest
├── lib/
│   └── BCClient.js                     HTTP client for the BC firmware API
├── drivers/
│   └── boiler_controller/
│       ├── driver.js                   Driver (pairing + Flow card wiring)
│       ├── device.js                   Device (polling, capabilities, commands)
│       └── pair/
│           └── start.html              Custom IP-entry pairing screen
├── locales/
│   ├── en.json
│   └── nl.json
└── assets/
    └── icon.svg
```

## Reference

- Device HTTP API: [bc-device-api.md](bc-device-api.md)
- Home Assistant integration (reference): [HA-ref/](HA-ref/)
- Homey Apps SDK: https://apps.developer.homey.app

---

### Home Assistant

The original Home Assistant integration lives in [HA-ref/](HA-ref/). Key difference: the HA version includes an in-process controller that reads a P1 power sensor and computes solar surplus autonomously. The Homey version delegates that automation to **Flows**, keeping the app lean and Homey-idiomatic.

- **Net mode**: `surplus = -net_value`
- **Split mode**: `surplus = return - usage`

In `auto` mode the boiler setpoint is `max(0, min(MAX_EXPORT_WATTS, boiler_watts + surplus))`. Because the surplus goes negative as soon as you start importing, the controller automatically backs off instead of getting stuck at 100%.

## Control Modes

| Mode | Behaviour |
| --- | --- |
| `auto` | Continuously reads the P1 surplus and sends the matching wattage to the boiler |
| `manual` | Sends a fixed wattage you specify with the **Manual Power** entity |
| `on` | Sets the boiler to 100% |
| `off` | Sets the boiler to 0% (default on startup) |

Switch modes with the **Control Mode** select entity on the device page or via automations.

## Calibration

Run the calibration sweep once so the BC device knows how many watts correspond to each output percentage. This is stored on the device itself.

1. Open the Boiler Controller device page and press **Calibrate Start**.
2. The integration sets the status to `Calibrating` and the Control Mode entity becomes unavailable while the sweep runs.
3. When the sweep finishes the integration returns to the previous control mode automatically.

To abort a running calibration press **Calibrate Stop**.

> **Before you start a manual calibration:**
> - The boiler must be **cooled down**. If it is already at temperature the heating element cannot reach the higher setpoints and the curve will be incomplete.
> - The sweep takes **at least 6 minutes** while it measures every percentage point against the actual wattage.
> - Running it manually is **optional** — the controller will calibrate itself automatically over time. Use the button only when you want an immediate, complete curve.


## Entities

### Controls

| Entity | Type | Description |
| --- | --- | --- |
| **Control Mode** | Select | Active control mode: `auto`, `manual`, `on`, `off`. Disabled during calibration. |
| **Manual Power** | Number (W) | Target wattage used in `manual` mode. Only available in `manual` mode. |
| **Calibrate Start** | Button | Starts an automated calibration run on the BC device. |
| **Calibrate Stop** | Button | Requests the active calibration run to stop. |

### Sensors

| Entity | Type | Description |
| --- | --- | --- |
| **Status** | Sensor (text) | `Running` when the boiler is heating, `Idle` when off, `Calibration` during a calibration run. |
| **Net Power** | Sensor (W) | *Net mode only.* Mirrors the configured signed P1 entity so you can confirm the source data. |
| **Grid Return** | Sensor (W) | *Split mode only.* Mirrors the configured grid-return (export) entity. |
| **Grid Usage** | Sensor (W) | *Split mode only.* Mirrors the configured grid-usage (import) entity. |
| **Last Control Update** | Sensor (timestamp) | Timestamp of the last heating command sent to the device. |
| **Device Power** | Sensor (W) | Live power draw reported by the BC device. |
| **Heating Percentage** | Sensor (%) | Current output percentage reported by the BC device. |
| **Device Temperature** | Sensor (°C) | External temperature sensor (I/O) reported by the BC device. |
| **Device Energy** | Sensor (kWh) | Cumulative energy consumed by the boiler. |
| **Firmware Version** | Sensor | BC device firmware version. |
| **IP Address** | Sensor | IP address of the BC device. |
| **WiFi Strength / RSSI / Uptime / Up Since** | Sensors | BC device diagnostics. |

## Example Automations

**Force the boiler on during off-peak hours:**
```yaml
alias: "Boiler on during off-peak"
trigger:
  - platform: time
    at: "23:00:00"
action:
  - service: select.select_option
    target:
      entity_id: select.boiler_controller_control_mode
    data:
      option: "on"
```

**Return to auto mode in the morning:**
```yaml
alias: "Boiler back to auto"
trigger:
  - platform: time
    at: "07:00:00"
action:
  - service: select.select_option
    target:
      entity_id: select.boiler_controller_control_mode
    data:
      option: auto
```

**Set a fixed wattage manually:**
```yaml
action:
  - service: select.select_option
    target:
      entity_id: select.boiler_controller_control_mode
    data:
      option: manual
  - service: number.set_value
    target:
      entity_id: number.boiler_controller_manual_power
    data:
      value: 1000
```

> Replace `boiler_controller` in the entity IDs with the slug of your config entry name if you chose a different name during setup.
