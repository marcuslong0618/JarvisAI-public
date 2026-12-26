import { Stack } from 'expo-router';
import { LinuxSandboxScreen } from '@/features/sandbox/LinuxSandboxScreen';

export default function SandboxRoute() {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <LinuxSandboxScreen />
    </>
  );
}
