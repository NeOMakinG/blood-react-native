import { StatusBar } from 'expo-status-bar'
import { useState } from 'react'
import { Button, ScrollView, StyleSheet, Text } from 'react-native'
import { hello } from 'blood-hello'
import { runBench } from './bench'
import { runSelfTest } from './selftest'

export default function App() {
  const r = hello.add(40, 2)
  const [lines, setLines] = useState<string[]>([])
  const [selftest] = useState<string[]>(() => {
    try {
      return runSelfTest()
    } catch (e) {
      return [`SELFTEST CRASHED ${String(e)}`]
    }
  })
  const run = () => {
    setLines(['running benchmark (blocks the JS thread for several seconds)...'])
    setTimeout(() => {
      try {
        setLines(runBench())
      } catch (e) {
        setLines([`benchmark failed: ${String(e)}`])
      }
    }, 100)
  }
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text testID="result">add(40, 2) = {r}</Text>
      {selftest.map((l, i) => (
        <Text key={`s${i}`} style={styles.line}>
          {l}
        </Text>
      ))}
      <Button title="Run benchmark" onPress={run} />
      {lines.map((l, i) => (
        <Text key={i} style={styles.line}>
          {l}
        </Text>
      ))}
      <StatusBar style="auto" />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { paddingTop: 80, paddingHorizontal: 12, backgroundColor: '#fff' },
  line: { fontFamily: 'Courier', fontSize: 11 },
})
