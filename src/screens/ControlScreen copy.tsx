// /**
//  * ControlScreen - Wheelchair Movement Control Interface
//  *
//  * This screen provides two large buttons for controlling
//  * the stair-climbing wheelchair:
//  *
//  *   [  UP  ]   - Tap to climb stairs (sends "UP")
//  *   [ DOWN ]   - Tap to descend stairs (sends "DN")
//  *
//  * Commands are sent as UTF-8 strings via Nordic UART Service.
//  */

// import React, { useState, useEffect, useCallback, useRef, MutableRefObject } from 'react';
// import {
//   View,
//   Text,
//   StyleSheet,
//   TouchableOpacity,
//   Alert,
//   Animated,
//   Easing,
// } from 'react-native';
// import bleManager, {
//   COMMAND,
//   ConnectionStatus,
// } from '../services/ble/BLEManager';

// interface ControlScreenProps {
//   onDisconnect: () => void;
// }

// const ControlScreen: React.FC<ControlScreenProps> = ({ onDisconnect }) => {
//   const [connectionStatus, setConnectionStatus] =
//     useState<ConnectionStatus>('connected');
//   const [activeCommand, setActiveCommand] = useState<string>('IDLE');
//   const [errorMessage, setErrorMessage] = useState<string | null>(null);
//   const [side, setSide] = useState<'left' | 'right'>('right');

//   // Glow animation for the status dot
//   const glowAnim = useRef(new Animated.Value(0.4)).current;

//   useEffect(() => {
//     const glow = Animated.loop(
//       Animated.sequence([
//         Animated.timing(glowAnim, {
//           toValue: 1,
//           duration: 1200,
//           easing: Easing.inOut(Easing.ease),
//           useNativeDriver: true,
//         }),
//         Animated.timing(glowAnim, {
//           toValue: 0.4,
//           duration: 1200,
//           easing: Easing.inOut(Easing.ease),
//           useNativeDriver: true,
//         }),
//       ]),
//     );
//     glow.start();
//     return () => glow.stop();
//   }, [glowAnim]);

//   useEffect(() => {
//     bleManager.setCallbacks({
//       onConnectionChange: (status: ConnectionStatus) => {
//         setConnectionStatus(status);
//         if (status === 'disconnected') {
//           setActiveCommand('IDLE');
//           Alert.alert(
//             'Connection Lost',
//             'The connection to the wheelchair has been lost.',
//             [{ text: 'OK', onPress: onDisconnect }],
//           );
//         }
//       },
//       onError: (message: string) => {
//         setErrorMessage(message);
//       },
//     });
//   }, [onDisconnect]);

//   const isConnected = connectionStatus === 'connected';

//   // Ref to hold the repeating interval for continuous command sending
//   const intervalRef: MutableRefObject<ReturnType<typeof setInterval> | null> =
//     useRef(null);

//   // Clean up interval on unmount
//   useEffect(() => {
//     return () => {
//       if (intervalRef.current) {
//         clearInterval(intervalRef.current);
//       }
//     };
//   }, []);

//   const sendCommand = useCallback(
//     async (command: string) => {
//       if (!isConnected) {
//         return;
//       }
//       setErrorMessage(null);
//       await bleManager.sendCommand(command as 'UP' | 'DN');
//     },
//     [isConnected],
//   );

//   /**
//    * Start sending a command repeatedly every 100ms while button is held.
//    * When side is 'left', UP and DOWN commands are swapped.
//    */
//   const getActualCommand = (command: string) => {
//     if (side === 'right') {
//       return command;
//     }

//     return command === COMMAND.MOVE_UP
//       ? COMMAND.MOVE_DOWN
//       : COMMAND.MOVE_UP;
//   };

//   const handlePressIn = useCallback(
//     (command: string, label: string) => {
//       if (!isConnected) {
//         return;
//       }
//       const actualCommand = getActualCommand(command);

//       setActiveCommand(
//         actualCommand === COMMAND.MOVE_UP
//           ? 'MOVING UP'
//           : 'MOVING DOWN'
//       );
//       // Send immediately on press
//       sendCommand(actualCommand);
//       // Then repeat every 100ms
//       intervalRef.current = setInterval(() => {
//         sendCommand(actualCommand);
//       }, 100);
//     },
//     [isConnected, sendCommand, side],
//   );

//   /**
//    * Stop sending commands when button is released.
//    * The firmware stops automatically when signals stop.
//    */
//   const handlePressOut = useCallback(() => {
//     if (intervalRef.current) {
//       clearInterval(intervalRef.current);
//       intervalRef.current = null;
//     }
//     setActiveCommand('IDLE');
//   }, []);

//   const handleDisconnect = useCallback(async () => {
//     await bleManager.disconnect();
//     onDisconnect();
//   }, [onDisconnect]);

//   const getStatusConfig = () => {
//     if (activeCommand === 'MOVING UP') {
//       return { label: 'Climbing', color: '#00E676', bg: '#00E67615' };
//     }
//     if (activeCommand === 'MOVING DOWN') {
//       return { label: 'Descending', color: '#448AFF', bg: '#448AFF15' };
//     }
//     return { label: 'Idle', color: '#8A8FA8', bg: '#8A8FA815' };
//   };

//   const statusConfig = getStatusConfig();

//   return (
//     <View style={styles.container}>
//       {/* Connection status bar */}
//       <View style={styles.statusBar}>
//         <View style={styles.statusLeft}>
//           <Animated.View
//             style={[
//               styles.statusDot,
//               {
//                 backgroundColor: isConnected ? '#00E676' : '#FF5252',
//                 opacity: isConnected ? glowAnim : 1,
//               },
//             ]}
//           />
//           <View>
//             <Text style={styles.statusLabel}>
//               {isConnected ? 'Connected' : connectionStatus === 'connecting' ? 'Connecting...' : 'Disconnected'}
//             </Text>
//             <Text style={styles.statusSub}>Bluetooth LE</Text>
//           </View>
//         </View>
//         {isConnected && (
//           <TouchableOpacity
//             style={styles.disconnectButton}
//             onPress={handleDisconnect}
//             activeOpacity={0.7}>
//             <Text style={styles.disconnectText}>Disconnect</Text>
//           </TouchableOpacity>
//         )}
//       </View>

//       {/* Active command display */}
//       <View style={[styles.commandBadge, { backgroundColor: statusConfig.bg }]}>
//         <View style={[styles.commandDot, { backgroundColor: statusConfig.color }]} />
//         <Text style={[styles.commandText, { color: statusConfig.color }]}>
//           {statusConfig.label}
//         </Text>
//       </View>

//       {/* Error display */}
//       {errorMessage && (
//         <View style={styles.errorContainer}>
//           <Text style={styles.errorText}>{errorMessage}</Text>
//         </View>
//       )}

//       {/* Side toggle */}
//       <View style={styles.sideToggleContainer}>
//         <Text style={styles.sideToggleLabel}>Lift Side</Text>
//         <View style={styles.sideToggle}>
//           <TouchableOpacity
//             style={[styles.sideOption, side === 'left' && styles.sideOptionActive]}
//             onPress={() => setSide('left')}
//             activeOpacity={0.8}>
//             <Text style={[styles.sideOptionText, side === 'left' && styles.sideOptionTextActive]}>
//               Left
//             </Text>
//           </TouchableOpacity>
//           <TouchableOpacity
//             style={[styles.sideOption, side === 'right' && styles.sideOptionActive]}
//             onPress={() => setSide('right')}
//             activeOpacity={0.8}>
//             <Text style={[styles.sideOptionText, side === 'right' && styles.sideOptionTextActive]}>
//               Right
//             </Text>
//           </TouchableOpacity>
//         </View>
//       </View>

//       {/* Control buttons */}
//       <View style={styles.controlsContainer}>
//         {/* UP Button — hold to continuously send "UP" */}
//         <TouchableOpacity
//           style={[
//             styles.controlButton,
//             styles.upButton,
//             activeCommand === 'MOVING UP' && styles.upButtonActive,
//             !isConnected && styles.buttonDisabled,
//           ]}
//           onPressIn={() => handlePressIn(COMMAND.MOVE_UP, 'MOVING UP')}
//           onPressOut={handlePressOut}
//           disabled={!isConnected}
//           activeOpacity={0.8}>
//           <Text style={styles.buttonIcon}>&#9650;</Text>
//           <Text style={styles.buttonText}>UP</Text>
//           <Text style={styles.buttonHint}>Hold to climb</Text>
//         </TouchableOpacity>

//         {/* DOWN Button — hold to continuously send "DN" */}
//         <TouchableOpacity
//           style={[
//             styles.controlButton,
//             styles.downButton,
//             activeCommand === 'MOVING DOWN' && styles.downButtonActive,
//             !isConnected && styles.buttonDisabled,
//           ]}
//           onPressIn={() => handlePressIn(COMMAND.MOVE_DOWN, 'MOVING DOWN')}
//           onPressOut={handlePressOut}
//           disabled={!isConnected}
//           activeOpacity={0.8}>
//           <Text style={styles.buttonIcon}>&#9660;</Text>
//           <Text style={styles.buttonText}>DOWN</Text>
//           <Text style={styles.buttonHint}>Hold to descend</Text>
//         </TouchableOpacity>
//       </View>
//     </View>
//   );
// };

// const styles = StyleSheet.create({
//   container: {
//     flex: 1,
//     backgroundColor: '#0A0E1A',
//   },
//   // Status bar
//   statusBar: {
//     flexDirection: 'row',
//     alignItems: 'center',
//     justifyContent: 'space-between',
//     paddingHorizontal: 20,
//     paddingVertical: 16,
//     backgroundColor: '#111628',
//     borderBottomWidth: 1,
//     borderBottomColor: '#1E2340',
//   },
//   statusLeft: {
//     flexDirection: 'row',
//     alignItems: 'center',
//   },
//   statusDot: {
//     width: 12,
//     height: 12,
//     borderRadius: 6,
//     marginRight: 12,
//   },
//   statusLabel: {
//     fontSize: 16,
//     fontWeight: '700',
//     color: '#EAEDF5',
//   },
//   statusSub: {
//     fontSize: 12,
//     color: '#555B78',
//     marginTop: 1,
//   },
//   disconnectButton: {
//     paddingHorizontal: 16,
//     paddingVertical: 8,
//     borderRadius: 10,
//     backgroundColor: '#FF525215',
//     borderWidth: 1,
//     borderColor: '#FF525230',
//   },
//   disconnectText: {
//     color: '#FF5252',
//     fontSize: 14,
//     fontWeight: '600',
//   },
//   // Command badge
//   commandBadge: {
//     flexDirection: 'row',
//     alignItems: 'center',
//     alignSelf: 'center',
//     paddingHorizontal: 20,
//     paddingVertical: 10,
//     borderRadius: 24,
//     marginTop: 20,
//     marginBottom: 8,
//   },
//   commandDot: {
//     width: 8,
//     height: 8,
//     borderRadius: 4,
//     marginRight: 10,
//   },
//   commandText: {
//     fontSize: 16,
//     fontWeight: '700',
//     letterSpacing: 1,
//     textTransform: 'uppercase',
//   },
//   // Error
//   errorContainer: {
//     backgroundColor: '#2A1520',
//     marginHorizontal: 20,
//     borderRadius: 12,
//     borderWidth: 1,
//     borderColor: '#FF525240',
//     padding: 12,
//     marginTop: 12,
//   },
//   errorText: {
//     color: '#FF8A80',
//     fontSize: 14,
//     textAlign: 'center',
//   },
//   // Controls
//   controlsContainer: {
//     flex: 1,
//     justifyContent: 'center',
//     alignItems: 'center',
//     paddingHorizontal: 24,
//     paddingBottom: 32,
//     gap: 24,
//   },
//   controlButton: {
//     width: '100%',
//     paddingVertical: 40,
//     borderRadius: 24,
//     alignItems: 'center',
//     justifyContent: 'center',
//     borderWidth: 1.5,
//   },
//   upButton: {
//     backgroundColor: '#0D2818',
//     borderColor: '#00E67640',
//     shadowColor: '#00E676',
//     shadowOffset: { width: 0, height: 4 },
//     shadowOpacity: 0.3,
//     shadowRadius: 12,
//     elevation: 6,
//   },
//   upButtonActive: {
//     backgroundColor: '#1A4028',
//     borderColor: '#00E67680',
//     shadowOpacity: 0.6,
//   },
//   downButton: {
//     backgroundColor: '#0D1828',
//     borderColor: '#448AFF40',
//     shadowColor: '#448AFF',
//     shadowOffset: { width: 0, height: 4 },
//     shadowOpacity: 0.3,
//     shadowRadius: 12,
//     elevation: 6,
//   },
//   downButtonActive: {
//     backgroundColor: '#142840',
//     borderColor: '#448AFF80',
//     shadowOpacity: 0.6,
//   },
//   buttonDisabled: {
//     opacity: 0.3,
//   },
//   buttonIcon: {
//     fontSize: 36,
//     color: '#EAEDF5',
//     marginBottom: 6,
//   },
//   buttonText: {
//     fontSize: 32,
//     fontWeight: '800',
//     color: '#EAEDF5',
//     letterSpacing: 3,
//   },
//   buttonHint: {
//     fontSize: 14,
//     color: '#555B78',
//     marginTop: 8,
//   },
//   // Side toggle
//   sideToggleContainer: {
//     alignItems: 'center',
//     paddingTop: 16,
//     paddingBottom: 4,
//   },
//   sideToggleLabel: {
//     fontSize: 13,
//     color: '#555B78',
//     fontWeight: '600',
//     letterSpacing: 1,
//     textTransform: 'uppercase',
//     marginBottom: 10,
//   },
//   sideToggle: {
//     flexDirection: 'row',
//     backgroundColor: '#111628',
//     borderRadius: 14,
//     borderWidth: 1,
//     borderColor: '#1E2340',
//     overflow: 'hidden',
//   },
//   sideOption: {
//     paddingHorizontal: 36,
//     paddingVertical: 12,
//   },
//   sideOptionActive: {
//     backgroundColor: '#1E2340',
//   },
//   sideOptionText: {
//     fontSize: 16,
//     fontWeight: '700',
//     color: '#555B78',
//     letterSpacing: 1,
//   },
//   sideOptionTextActive: {
//     color: '#EAEDF5',
//   },
// });

// export default ControlScreen;
