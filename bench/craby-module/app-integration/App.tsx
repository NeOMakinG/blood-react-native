import { StatusBar } from 'expo-status-bar'
import { useEffect, useState } from 'react'
import { Button, Platform, ScrollView, Settings, StyleSheet, Text } from 'react-native'
import { hashLoop, runBench } from './bench'
import { runSelfTest } from './selftest'

const run = (f: () => string[]) => {
  try {
    return f()
  } catch (e) {
    return [`CRASHED ${String(e)}`]
  }
}

// iOS only: `simctl launch <udid> dev.bloodrn.craby -run bench` runs without a tap and stores the text in the user defaults.
// `-run hash` calls fnv1a for 20 s, for a profiler.
const autorun = Platform.OS === 'ios' ? Settings.get('run') : undefined

export default function App() {
  const [selftest] = useState(() => run(runSelfTest))
  const [bench, setBench] = useState<string[]>([])
  useEffect(() => {
    if (autorun !== 'bench' && autorun !== 'hash') return
    setTimeout(() => {
      const out = run(autorun === 'bench' ? runBench : hashLoop)
      setBench(out)
      Settings.set({ bench: out.join('\n'), benchAt: Date.now() })
    }, 1000)
  }, [])
  return (
    <ScrollView contentContainerStyle={styles.container}>
      {[...selftest, ...bench].map((l, i) => (
        <Text key={i} style={styles.line}>
          {l}
        </Text>
      ))}
      <Button title="Run benchmark" onPress={() => setBench(run(runBench))} />
      <StatusBar style="auto" />
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: { paddingTop: 80, paddingHorizontal: 12, backgroundColor: '#fff' },
  line: { fontFamily: 'Courier', fontSize: 11 },
})
