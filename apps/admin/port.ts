/**
 * Порт дашборда: ADMIN_PORT важнее PORT, иначе 3100.
 *
 * Один .env на оба процесса не годится: игровой сервер занимает PORT=3000,
 * поэтому у дашборда своя переменная. Пустое, нечисловое или нулевое значение
 * считается незаданным.
 *
 * Правило живёт в одном модуле: и сервер дашборда, и его Vite-прокси берут порт
 * отсюда, иначе прокси разъедется с сервером.
 */
export function resolveAdminPort(env: NodeJS.ProcessEnv): number {
  for (const raw of [env.ADMIN_PORT, env.PORT]) {
    if (typeof raw !== 'string') continue;
    const port = Number(raw.trim());
    if (Number.isFinite(port) && port > 0) return port;
  }
  return 3100;
}
