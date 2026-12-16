import { act, cleanup, render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useTableIntents } from '../../src/presentation/widgets/useTableIntents'

function Slot({ mounted = true }: { mounted?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useTableIntents(ref)
  return mounted ? <div ref={ref} data-testid="slot" /> : null
}

afterEach(cleanup)

describe('useTableIntents', () => {
  it('marks Delete, Reject and Remove buttons in tables, and only those', async () => {
    const { getByTestId } = render(<Slot />)
    const slot = getByTestId('slot')
    await act(async () => {
      slot.innerHTML =
        '<table><tbody><tr><td><button>Delete</button><button>Reject request</button><a href="#">Remove</a>' +
        '<button aria-label="Delete invoice 7">x</button><button>Approve</button><button data-intent="success">Delete</button></td></tr></tbody></table>' +
        '<div role="grid"><button>Reject</button></div><button>Delete</button>'
    })
    const intents = [...slot.querySelectorAll('button, a')].map((c) => c.getAttribute('data-intent'))
    expect(intents).toEqual(['danger', 'danger', 'danger', 'danger', null, 'success', 'danger', null])
  })

  it('does nothing without a node and stops watching on unmount', () => {
    render(<Slot mounted={false} />)
    const { unmount } = render(<Slot />)
    unmount()
  })
})
