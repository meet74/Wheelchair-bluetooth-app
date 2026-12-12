# Stair Lift Remote

A Bluetooth remote for a stair lift, built with React Native. Connect to the lift,
then hold Up or Down to move it. The lift stops when you release the button or
when the Bluetooth signal is lost.

## Requirements

- Node 22.11 or newer
- Xcode (for iOS)
- CocoaPods, installed through Bundler
- Android Studio (for Android)

## Setup

```
npm install
cd ios && bundle exec pod install && cd ..
npm run ios
npm run android
```

Run `npm start` in a separate terminal if Metro does not start on its own.

## BLE protocol

The lift exposes the Nordic UART service.

- Service UUID: `6E400001-B5A3-F393-E0A9-E50E24DCCA9E`
- RX characteristic (write without response): `6E400002-B5A3-F393-E0A9-E50E24DCCA9E`

While a button is held, the app writes the ASCII text `UP` or `DN` to the RX
characteristic every 100 ms. There is no stop command. The firmware stops the
lift when commands stop arriving.

## Project structure

- `App.tsx` switches between the scanner and the control screen
- `src/screens/ScannerScreen.tsx` scans for devices and connects
- `src/screens/ControlScreen.tsx` holds the Up and Down buttons
- `src/services/ble/BLEManager.ts` wraps react-native-ble-plx
- `src/utils/` has the base64 helper and permission requests

## Tests

```
npm test
```
