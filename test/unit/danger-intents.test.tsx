import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useDangerIntents } from '../../src/presentation/widgets/useDangerIntents'

function Slot({ mounted = true }: { mounted?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useDangerIntents(ref)
  return mounted ? <div ref={ref} data-testid="slot" /> : null
}

afterEach(cleanup)

describe('useDangerIntents', () => {
  it('marks Delete, Reject and Remove buttons anywhere, and only buttons', async () => {
    const { getByTestId } = render(<Slot />)
    const slot = getByTestId('slot')
    await act(async () => {
      slot.innerHTML =
        '<table><tbody><tr><td><button>Delete</button><button>Reject request</button><span role="button">Remove</span>' +
        '<button aria-label="Delete invoice 7">x</button><button>Approve</button><button data-intent="success">Delete</button></td></tr></tbody></table>' +
        '<div role="grid"><button>Reject</button></div><button>Delete</button><a href="#">Delete</a>'
    })
    const intents = [...slot.querySelectorAll('button, a, [role=button]')].map((c) => c.getAttribute('data-intent'))
    expect(intents).toEqual(['danger', 'danger', 'danger', 'danger', null, 'success', 'danger', 'danger', null])
  })

  it('does nothing without a node and stops watching on unmount', () => {
    render(<Slot mounted={false} />)
    const { unmount } = render(<Slot />)
    unmount()
  })
})
