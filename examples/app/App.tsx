import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import * as Linking from 'expo-linking'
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
  // `bloodrn://bench` starts the benchmark (used by the device test scripts)
  useEffect(() => {
    // benchmark builds set EXPO_PUBLIC_BENCH=1 at bundle time
    if (process.env.EXPO_PUBLIC_BENCH === '1') setTimeout(run, 2000)
    const sub = Linking.addEventListener('url', (e) => e.url.includes('bench') && run())
    Linking.getInitialURL().then((u) => u?.includes('bench') && run())
    return () => sub.remove()
  }, [])
  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text testID="result">add(40, 2) = {r}</Text>
      <Text style={styles.line}>
        {selftest[0]} ({selftest.length - 1} checks)
      </Text>
      {selftest.slice(1).filter((l) => !l.startsWith('PASS')).map((l, i) => (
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
  line: { fontFamily: 'Courier', fontSize: 10 },
})
