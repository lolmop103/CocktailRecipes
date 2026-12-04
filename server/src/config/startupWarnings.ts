/** Misconfigurations worth a log line at start; the server still runs. */
export function startupWarnings(settings: {
  NODE_ENV: string;
  ALLOW_WEAK_ADMIN_HASH: boolean;
}): string[] {
  const warnings: string[] = [];
  if (settings.NODE_ENV === 'production' && settings.ALLOW_WEAK_ADMIN_HASH) {
    warnings.push(
      'ALLOW_WEAK_ADMIN_HASH is on in production: the test-only admin hash is accepted. Turn it off.',
    );
  }
  return warnings;
}
