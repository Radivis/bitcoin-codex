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

export function railPhaseForActiveScope<TScope, TPhase extends string>(
  snapshotScope: TScope | null | undefined,
  activeScope: TScope | null | undefined,
  phase: TPhase,
  scopesEqual: (
    left: TScope | null | undefined,
    right: TScope | null | undefined,
  ) => boolean,
): TPhase | 'not-configured' {
  return scopesEqual(snapshotScope, activeScope) ? phase : 'not-configured'
}
