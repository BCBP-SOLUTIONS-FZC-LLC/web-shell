import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useButtonIntents } from '../../src/presentation/widgets/useButtonIntents'

function Slot({ mounted = true }: { mounted?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useButtonIntents(ref)
  return mounted ? <div ref={ref} data-testid="slot" /> : null
}

afterEach(cleanup)

const intents = (slot: HTMLElement) => [...slot.querySelectorAll('button, [role=button], a.bg-aura-primary')].map((c) => c.getAttribute('data-intent'))

describe('useButtonIntents', () => {
  it('colours buttons by what they do, in a table or not', async () => {
    const { getByTestId } = render(<Slot />)
    const slot = getByTestId('slot')
    await act(async () => {
      slot.innerHTML =
        '<table><tbody><tr><td><button>Delete</button><button>Reject request</button><span role="button">Remove</span>' +
        '<button aria-label="Delete invoice 7">x</button><button>Approve</button><button data-intent="info">Delete</button></td></tr></tbody></table>' +
        '<a class="bg-aura-primary" href="#">Use this starter</a><a href="#">Delete</a><button>+ Upload Enquiry</button><button>Retry</button><button>View details →</button><button>Filters</button><button>Invite user</button>'
    })
    await vi.waitFor(() => expect(intents(slot)[0]).toBe('danger'))
    expect(intents(slot)).toEqual(['danger', 'danger', 'danger', 'danger', 'success', 'info', 'primary', 'primary', 'warning', 'info', 'neutral', 'primary'])
  })

  it('colours no icon button, page number, toggle or tab, and leaves a card alone, but sizes all but the card', async () => {
    const { getByTestId } = render(<Slot />)
    const slot = getByTestId('slot')
    await act(async () => {
      slot.innerHTML =
        '<button><svg></svg></button><button>12</button><button aria-pressed="false">Mine</button><button role="tab">Members</button>' +
        '<button><div>My Tickets</div><p>5</p></button>'
    })
    await vi.waitFor(() => expect(slot.querySelector('button[data-btn]')).not.toBeNull())
    expect(intents(slot)).toEqual([null, null, null, null, null])
    expect([...slot.querySelectorAll('button')].map((c) => c.hasAttribute('data-btn'))).toEqual([true, true, true, true, false])
  })

  it('judges a button again when its label or role changes, and never touches an intent the remote set', async () => {
    const { getByTestId } = render(<Slot />)
    const slot = getByTestId('slot')
    await act(async () => {
      slot.innerHTML = '<button id="a">Invite user</button><button id="b" data-intent="info">Delete</button>'
    })
    const a = slot.querySelector('#a')!
    await vi.waitFor(() => expect(a.getAttribute('data-intent')).toBe('primary'))
    await act(async () => {
      a.textContent = 'Delete'
    })
    await vi.waitFor(() => expect(a.getAttribute('data-intent')).toBe('danger'))
    await act(async () => {
      a.setAttribute('aria-pressed', 'false')
    })
    await vi.waitFor(() => expect(a.hasAttribute('data-intent')).toBe(false))
    expect(slot.querySelector('#b')!.getAttribute('data-intent')).toBe('info')
  })

  it('does not scan again for text that changes outside any button, and scans once per frame for many button changes', async () => {
    const { getByTestId } = render(<Slot />)
    const slot = getByTestId('slot')
    await act(async () => {
      slot.innerHTML = '<p id="draft">a</p><div id="bar"></div>'
    })
    const scan = vi.spyOn(slot, 'querySelectorAll')
    await act(async () => {
      for (let i = 0; i < 20; i++) slot.querySelector('#draft')!.textContent += ' word'
      await new Promise((r) => requestAnimationFrame(() => r(null)))
    })
    expect(scan).not.toHaveBeenCalled()
    await act(async () => {
      for (let i = 0; i < 20; i++) slot.querySelector('#bar')!.insertAdjacentHTML('beforeend', '<button>Retry</button>')
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r(null))))
    })
    expect(scan).toHaveBeenCalledTimes(1)
    expect(intents(slot).every((i) => i === 'warning')).toBe(true)
  })

  it('does nothing without a node and stops watching on unmount', () => {
    render(<Slot mounted={false} />)
    const { unmount } = render(<Slot />)
    unmount()
  })
})
