export const separatorPattern = /-{2,}|[|｜]|\t|&#(?:[xX]0*9|0*9);| {2,}/g

export function parseAccount(value) {
  return value.replace(separatorPattern, '\n')
}
