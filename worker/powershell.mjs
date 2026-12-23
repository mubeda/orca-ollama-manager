// Windows PowerShell, which every Windows has. The path comes from `process.env`, because in a copy of it the case of
// the names counts, and Git Bash writes SYSTEMROOT. From a terminal of PowerShell 7 the environment names modules that
// this older one cannot load.
export const powershell = (env = process.env) => ({
  program: `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
  env: Object.fromEntries(Object.entries(env).filter(([name]) => name.toUpperCase() !== 'PSMODULEPATH'))
})
