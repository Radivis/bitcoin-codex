export function railScopesEqual<TScope>(
  left: TScope | null | undefined,
  right: TScope | null | undefined,
  scopeKey: (scope: TScope) => string,
): boolean {
  if (left == null || right == null) {
    return false
  }
  return scopeKey(left) === scopeKey(right)
}
