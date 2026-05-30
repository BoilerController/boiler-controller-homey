The Boiler Controller app connects Homey to the Powerbaas Boiler Controller — a local Wi-Fi device that controls a domestic boiler via a 0-10 V analogue output or SSR.

Features:
- Monitor real-time boiler power (W), water temperature (°C) and total energy (kWh)
- Control heating level with a 0–100 % slider directly from the Homey device tile
- Three quick modes: Off (0 %), On (100 %), Manual (use slider)
- Set heating power in watts via Flow actions — great for solar-surplus automation
- Maintenance actions for device reboot and automatic power calibration
- Configurable poll interval

Getting started:
1. Open Homey and go to Devices → Add device → Boiler Controller
2. Enter the local IP address or hostname of your Boiler Controller (e.g. 192.168.1.100 or pb-bc-1234.local)
3. Homey will confirm the connection and add the device

Solar-surplus automation example:
Use a Homey Flow to read your P1 smart meter or solar inverter data and call the "Set heating power" action card with the surplus wattage. The Boiler Controller will use its calibration curve to translate watts to the correct heating level.

Requirements:
- Homey Pro (local network required)
- Powerbaas Boiler Controller firmware v1+
