import { StyleSheet, Text, View } from 'react-native';

export function ReviewerModeBanner() {
  return (
    <View style={styles.banner} accessibilityRole="alert" testID="reviewer-mode-banner">
      <Text style={styles.text}>App Review access · Read only</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: '#3B2A63',
    paddingHorizontal: 16,
    paddingVertical: 8,
    alignItems: 'center',
  },
  text: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
});
