import { registerRootComponent } from 'expo';
import { useEffect, useState } from 'react';
import { Linking, ScrollView, Text } from 'react-native';
import { runFinalNativeAudit, reopenFinalNativeAudit } from './native-audit';
import { pauseRestoreBeforeCommit, retryInterruptedRestore } from './restore-faults';

function App() {
  const [status, setStatus] = useState('Disposable release QA running');
  useEffect(() => {
    void (async () => {
      const url = await Linking.getInitialURL();
      if (url?.includes('mode=interrupt')) return pauseRestoreBeforeCommit();
      if (url?.includes('mode=retry')) {
        await retryInterruptedRestore();
        console.log('FINAL_QA PASS retry');
        setStatus('PASS retry');
        return;
      }
      const mode = url?.includes('mode=reopen') ? 'reopen' : 'suite';
      await (mode === 'reopen' ? reopenFinalNativeAudit() : runFinalNativeAudit());
      console.log(`FINAL_QA PASS ${mode}`);
      setStatus(`PASS ${mode}: migrations, trip/stay/photo/pin workflows, archive integrity and SQLite close.`);
    })().catch(error => {
      console.error(`FINAL_QA FAIL ${String(error)}`);
      setStatus(`FAIL ${String(error)}`);
    });
  }, []);
  return <ScrollView contentContainerStyle={{ padding: 36 }}><Text>{status}</Text></ScrollView>;
}
registerRootComponent(App);
