import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, StatusBar, Image } from 'react-native';
import { COLORS } from '../theme/colors';

interface SplashScreenProps {
  onContinue: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onContinue }) => {
  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" />
      
      <View style={styles.centerContent}>
        <View style={styles.logoCircle}>
          <Image
            source={require('../assets/sgi_shield_logo.png')}
            style={styles.sgiLogo}
            resizeMode="contain"
          />
        </View>

        <Text style={styles.title}>WHERE IS MY BUS?</Text>
        <Text style={styles.collegeName}>Sanjay Ghodawat Institute</Text>
        <View style={styles.divider} />
        <Text style={styles.tagline}>
          Your Journey, Just a Tap Away..!!
        </Text>

        <View style={styles.featureBox}>
          <Text style={styles.featureItem}>• Real-Time Driver Shared GPS</Text>
          <Text style={styles.featureItem}>• Bus Approaching Distance Alerts</Text>
          <Text style={styles.featureItem}>• Role-Based Transport Administration</Text>
          <Text style={styles.featureItem}>• Student Fee Receipts & Bus Announcements</Text>
        </View>
      </View>

      <View style={styles.footer}>
        <TouchableOpacity style={styles.button} onPress={onContinue} activeOpacity={0.85}>
          <Text style={styles.buttonText}>GET STARTED  →</Text>
        </TouchableOpacity>
        <Text style={styles.footerNote}>SGI Campus Transport Cell • Kolhapur</Text>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.white,
    justifyContent: 'space-between',
    padding: 24
  },
  centerContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center'
  },
  logoCircle: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: COLORS.white,
    borderWidth: 3,
    borderColor: COLORS.primary,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 20,
    overflow: 'hidden',
    elevation: 4
  },
  sgiLogo: {
    width: 88,
    height: 88
  },
  title: {
    fontSize: 24,
    fontWeight: '900',
    color: COLORS.primary,
    letterSpacing: 1,
    textAlign: 'center'
  },
  collegeName: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 4,
    letterSpacing: 0.5
  },
  divider: {
    width: 60,
    height: 3,
    backgroundColor: COLORS.primary,
    marginVertical: 12,
    borderRadius: 2
  },
  tagline: {
    fontSize: 12,
    color: COLORS.textMuted,
    textAlign: 'center',
    paddingHorizontal: 20,
    lineHeight: 18
  },
  featureBox: {
    marginTop: 24,
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: COLORS.borderLight,
    borderRadius: 12,
    padding: 14,
    width: '100%',
    maxWidth: 320
  },
  featureItem: {
    fontSize: 12,
    color: COLORS.text,
    fontWeight: '600',
    marginVertical: 3
  },
  footer: {
    width: '100%',
    alignItems: 'center'
  },
  button: {
    backgroundColor: COLORS.primary,
    width: '100%',
    paddingVertical: 15,
    borderRadius: 10,
    alignItems: 'center',
    elevation: 3
  },
  buttonText: {
    color: COLORS.white,
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1
  },
  footerNote: {
    color: COLORS.textMuted,
    fontSize: 11,
    marginTop: 12
  }
});
