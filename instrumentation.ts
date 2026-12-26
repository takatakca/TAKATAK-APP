// Démarre la file de travaux (synchronisation Clover, purge de rétention)
// une seule fois par processus serveur Node.
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startWorker } = await import('./lib/jobs');
    startWorker();
  }
}
