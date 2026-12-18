import { act, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localStorageRememberedEmail as remembered } from '../../src/infrastructure/storage/rememberedEmail'
import { hasPermission, roleMapAuthorizer, setAuthorizer, setAuthzSubject } from '@bcbp-solutions-fzc-llc/frontend-sdk/authz'
import { createTestPlatform } from '@bcbp-solutions-fzc-llc/frontend-sdk/testing'
import { ADMIN_ENTRY, ADMIN_PERMISSIONS, BILLING_ENTRY, IAM_ROLES, permissions } from '../../src/domain/rules/permissions'
import { hideScreen, resetScreen, showScreen } from '../../src/app/layouts/screen'

describe('localStorageRememberedEmail (the RememberedEmailRepository)', () => {
  it('round-trips and clears', () => {
    expect(remembered.get()).toBe('')
    remembered.save(' ada@bcbp.com ', true)
    expect(remembered.get()).toBe('ada@bcbp.com')
    remembered.save('ada@bcbp.com', false)
    expect(remembered.get()).toBe('')
  })

  it('remembers a bare workspace name', () => {
    remembered.save(' acme ', true)
    expect(remembered.get()).toBe('acme')
  })

  it.each([
    'https://app.example.com/t/acme/invite?token=secret',
    'app.example.com/t/acme#code=abc',
    '/auth/callback?code=abc&state=xyz',
    'x'.repeat(255),
  ])('never stores a URL or an over-long value (a link can carry a token), and forgets what it held: %s', (typed) => {
    remembered.save('ada@bcbp.com', true)
    remembered.save(typed, true)
    expect(remembered.get()).toBe('')
    expect(localStorage.getItem('bcbp.loginEmail')).toBeNull()
  })

  it('returns an empty email when the flag is set without one', () => {
    localStorage.setItem('bcbp.rememberEmail', 'true')
    expect(remembered.get()).toBe('')
  })

  it('survives blocked storage', () => {
    const blocked = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('localStorage', { getItem: blocked, setItem: blocked, removeItem: blocked })
    expect(remembered.get()).toBe('')
    expect(() => remembered.save('a@b.c', true)).not.toThrow()
  })
})

describe('permissions (IAM P-35 roles, §10.4 grants)', () => {
  afterEach(() => platform?.reset())
  let platform: ReturnType<typeof createTestPlatform> | undefined

  const can = (roles: string[], action: string, resource: string) => {
    platform?.reset()
    platform = createTestPlatform()
    setAuthorizer(roleMapAuthorizer(permissions))
    setAuthzSubject({ roles, tenantId: 't-1' })
    return hasPermission(action, resource)
  }

  it("keys only on IAM's closed role set, so no key is dead", () => {
    expect(Object.keys(permissions).sort()).toEqual([...IAM_ROLES].sort())
  })

  it('lets every active member view members and tenders', () => {
    for (const role of IAM_ROLES) {
      expect(permissions[role]).toContain('read:members')
      expect(permissions[role]).toContain('read:tender')
    }
  })

  // Workflow spec §4.3, for the task inbox in mfe-dashboard: access by permission, never by role name.
  it('lets every role act on workflow tasks, and only tenant admins and owners manage workflow runs', () => {
    for (const role of IAM_ROLES) {
      expect(can(['member', role], 'act', 'tasks'), role).toBe(true)
      expect(can([role], 'manage', 'workflow-runs'), role).toBe(role === 'tenant_admin' || role === 'tenant_owner')
    }
    expect(can([], 'act', 'tasks')).toBe(false)
  })

  // workflow-product-screen-spec §4.3 (the UI may grant less than the services, never more).
  it.each([
    ['manage', 'workflows', ['tenant_admin', 'tenant_owner']],
    ['manage', 'connector-credentials', ['tenant_admin', 'tenant_owner']],
    ['start', 'workflows', ['tender_admin', 'tenant_admin', 'tenant_owner']],
    ['read', 'workflows', ['tender_admin', 'tenant_admin', 'tenant_owner']],
  ] as const)('grants %s:%s to %j only', (action, resource, allowed) => {
    for (const role of IAM_ROLES) {
      expect(can([role], action, resource), role).toBe((allowed as readonly string[]).includes(role))
    }
  })

  it('does not count the workflow grants among the IAM admin grants', () => {
    for (const p of ['manage:workflow-runs', 'manage:workflows', 'manage:connector-credentials', 'start:workflows', 'read:workflows', 'act:tasks']) {
      expect(ADMIN_PERMISSIONS).not.toContain(p)
    }
  })

  // LLM spec §4.3 / §4.4: a preparator is a plain member and must be able to draft.
  it('lets every role use AI drafting, and grants the corpus rights by level', () => {
    for (const role of IAM_ROLES) expect(permissions[role], role).toContain('use:ai-drafting')
    for (const p of ['read:knowledge-collections', 'read:collection-grants']) {
      expect(permissions.member).not.toContain(p)
      for (const role of ['tender_admin', 'tenant_admin', 'tenant_owner'] as const) expect(permissions[role], role).toContain(p)
    }
    for (const role of ['member', 'tender_admin'] as const) expect(permissions[role]).not.toContain('manage:collection-retention')
    for (const role of ['tenant_admin', 'tenant_owner'] as const) expect(permissions[role]).toContain('manage:collection-retention')
  })

  it('lets only tenant owners and tenant admins manage members', () => {
    expect(can(['member', 'tenant_owner'], 'manage', 'members')).toBe(true)
    expect(can(['member', 'tenant_admin'], 'manage', 'members')).toBe(true)
    expect(can(['member', 'tender_admin'], 'manage', 'members')).toBe(false)
    expect(can(['member'], 'manage', 'members')).toBe(false)
    expect(can(['member'], 'read', 'members')).toBe(true)
  })

  it('gives tenant owners everything tenant admins get, plus the owner-only rights', () => {
    expect(permissions.tenant_owner).toEqual(expect.arrayContaining([...permissions.tenant_admin]))
    expect(permissions.tenant_owner.filter((p) => !permissions.tenant_admin.includes(p)).sort()).toEqual([
      'cancel:subscription',
      'change:plan',
      'manage:admin-roles',
      'manage:payment-method',
      'manage:tenant-settings',
    ])
  })

  // Billing rights are the Commercial product's, not IAM's: a tenant admin reads billing, an owner also changes it, a
  // member has none, and none of them is an IAM admin grant (mfe-admin must not treat them as `/admin` access).
  it('grants billing by role and keeps it out of the IAM admin grants', () => {
    const billing = ['read:billing', 'download:invoices', 'manage:subscription', 'change:plan', 'cancel:subscription', 'manage:payment-method']
    expect(permissions.member.filter((p) => billing.includes(p))).toEqual([])
    expect(permissions.tender_admin.filter((p) => billing.includes(p))).toEqual([])
    expect(permissions.tenant_admin.filter((p) => billing.includes(p)).sort()).toEqual(['download:invoices', 'manage:subscription', 'read:billing'])
    expect(permissions.tenant_owner.filter((p) => billing.includes(p)).sort()).toEqual([...billing].sort())
    for (const p of billing) expect(ADMIN_PERMISSIONS).not.toContain(p)
    expect(`${BILLING_ENTRY.action}:${BILLING_ENTRY.resource}`).toBe('read:billing')
  })

  // The Admin sub-menu's Knowledge entry needs both rights: a tender admin reads collections but may not manage members.
  it('gives read:knowledge-collections and manage:members together to tenant admins and owners only', () => {
    const both = IAM_ROLES.filter((r) => can(['member', r], 'read', 'knowledge-collections') && can(['member', r], 'manage', 'members'))
    expect([...both].sort()).toEqual(['tenant_admin', 'tenant_owner'])
  })

  // IAM screen spec v0.1 §4.3 (the UI may grant less than IAM, never more).
  it.each([
    ['manage', 'admin-roles', ['tenant_owner']],
    ['manage', 'tenant-settings', ['tenant_owner']],
    ['manage', 'sso', ['tenant_admin', 'tenant_owner']],
    ['manage', 'delegation-policy', ['tenant_admin', 'tenant_owner']],
    ['read', 'audit', ['tenant_admin', 'tenant_owner']],
    ['manage', 'tender-access', ['tender_admin', 'tenant_admin', 'tenant_owner']],
  ] as const)('grants %s:%s to %j only', (action, resource, allowed) => {
    for (const role of IAM_ROLES) {
      expect(can(['member', role], action, resource), role).toBe(role !== 'member' && (allowed as readonly string[]).includes(role))
    }
  })

  it('lists the IAM admin grants, none of which a member or tender admin holds', () => {
    expect([...ADMIN_PERMISSIONS].sort()).toEqual([
      'manage:admin-roles',
      'manage:collection-retention',
      'manage:delegation-policy',
      'manage:members',
      'manage:sso',
      'manage:tenant-settings',
      'read:audit',
    ])
    for (const p of ADMIN_PERMISSIONS) {
      expect(permissions.member).not.toContain(p)
      expect(permissions.tender_admin).not.toContain(p)
    }
  })

  // mfe-admin's useAdminAccess is "manage:members or any admin permission": the sidebar's one check
  // (ADMIN_ENTRY) is the same rule only while every role with an admin grant holds manage:members.
  it('gives manage:members to every role that holds any admin grant, so the Admin entry check is exact', () => {
    expect(`${ADMIN_ENTRY.action}:${ADMIN_ENTRY.resource}`).toBe('manage:members')
    for (const role of IAM_ROLES) {
      const anyAdmin = permissions[role].some((p) => ADMIN_PERMISSIONS.includes(p))
      expect(permissions[role].includes('manage:members'), role).toBe(anyAdmin)
    }
  })

  it("names every permission as the SDK's action:resource (one colon), or the authorizer throws at boot", () => {
    expect(() => roleMapAuthorizer(permissions)).not.toThrow()
  })

  it('grants nothing for a department level, which is never a role', () => {
    expect(can(['preparator'], 'update', 'tender')).toBe(false)
    expect(can(['preparator'], 'read', 'tender')).toBe(false)
  })
})

describe('screen host', () => {
  afterEach(() => act(() => resetScreen()))

  it('shows, hides and reuses one full-screen host', () => {
    act(() => showScreen(<p>first</p>))
    const host = document.getElementById('shell-screen')!
    expect(host).toHaveClass('fixed', 'inset-0')
    expect(host.hidden).toBe(false)
    expect(screen.getByText('first')).toBeInTheDocument()

    act(() => hideScreen())
    expect(host.hidden).toBe(true)
    expect(screen.queryByText('first')).not.toBeInTheDocument()

    act(() => showScreen(<p>second</p>))
    expect(document.querySelectorAll('#shell-screen')).toHaveLength(1)
    expect(host.hidden).toBe(false)
  })

  it('tolerates hide and reset before anything was shown', () => {
    expect(() => {
      hideScreen()
      resetScreen()
    }).not.toThrow()
  })
})
