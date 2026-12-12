// Reads a comma separated env var ("a,b,c") into a trimmed list without blanks.
export const envList = (name: string): string[] =>
  (process.env[name] || '')
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
