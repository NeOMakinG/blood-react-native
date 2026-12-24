import { StatusBar } from 'expo-status-bar'
import { StyleSheet, Text, View } from 'react-native'
import { hello } from 'blood-hello'

export default function App() {
  const r = hello.add(40, 2)
  return (
    <View style={styles.container}>
      <Text testID="result">add(40, 2) = {r}</Text>
      <StatusBar style="auto" />
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
})
