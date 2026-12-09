import { describe, expect, it } from 'vitest'
import {
  clearScopeQueries,
  createScopedQueryClient,
  normalizeQueryParams,
  queryKeys,
  resetAccountCache,
} from './query-keys.js'

describe('CACHE-SCOPE-01 account and school QueryKey scope isolation', () => {
  it('binds principalId and schoolId at the top level and canonicalizes query params', () => {
    const key1 = queryKeys.catalog.directory(
      { principalId: 'user-a', schoolId: 'buaa' },
      { sort: 'popular', dept: 'cs', empty: '', omit: undefined },
    )
    const key2 = queryKeys.catalog.directory(
      { principalId: 'user-a', schoolId: 'buaa' },
      { dept: 'cs', sort: 'popular' },
    )
    expect(key1).toEqual(['user-a', 'buaa', 'catalog', 'directory', { dept: 'cs', sort: 'popular' }])
    expect(key1).toEqual(key2)
    expect(normalizeQueryParams({ b: 2, a: 1, c: null })).toEqual({ a: 1, b: 2 })
  })

  it('clears previous school scope on school switch and wipes all Account A data on sign-out/switch', async () => {
    const qc = createScopedQueryClient()
    const scopeASchool1 = { principalId: 'user-a', schoolId: 'buaa' }
    const scopeASchool2 = { principalId: 'user-a', schoolId: 'pku' }
    const scopeBSchool1 = { principalId: 'user-b', schoolId: 'buaa' }

    qc.setQueryData(queryKeys.catalog.object(scopeASchool1, 'c1'), { id: 'c1', name: 'BUAA Calculus' })
    qc.setQueryData(queryKeys.reviews.mine(scopeASchool1), { items: [{ id: 'draft-a' }] })
    qc.setQueryData(queryKeys.catalog.object(scopeASchool2, 'c2'), { id: 'c2', name: 'PKU Algebra' })

    // Switching school clears old school scope synchronously before awaiting.
    const clearing = clearScopeQueries(qc, scopeASchool1)
    expect(qc.getQueryData(queryKeys.catalog.object(scopeASchool1, 'c1'))).toBeUndefined()
    expect(qc.getQueryData(queryKeys.reviews.mine(scopeASchool1))).toBeUndefined()
    await clearing
    expect(qc.getQueryData(queryKeys.catalog.object(scopeASchool2, 'c2'))).toEqual({ id: 'c2', name: 'PKU Algebra' })

    // Signing out or switching to Account B synchronously wipes Account A while preserving subsequent Account B writes.
    const resetting = resetAccountCache(qc)
    expect(qc.getQueryCache().getAll()).toHaveLength(0)
    qc.setQueryData(queryKeys.catalog.object(scopeBSchool1, 'c-new'), { id: 'c-new', name: 'Account B Course' })
    await resetting
    expect(qc.getQueryData(queryKeys.catalog.object(scopeBSchool1, 'c1'))).toBeUndefined()
    expect(qc.getQueryData(queryKeys.reviews.mine(scopeBSchool1))).toBeUndefined()
    expect(qc.getQueryData(queryKeys.catalog.object(scopeBSchool1, 'c-new'))).toEqual({ id: 'c-new', name: 'Account B Course' })
  })
})
