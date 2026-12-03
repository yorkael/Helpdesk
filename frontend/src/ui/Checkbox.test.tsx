import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Checkbox } from './Checkbox'

describe('Checkbox', () => {
  it('is a checkbox named by its label', () => {
    render(<Checkbox label="Assigned to me" />)

    expect(screen.getByRole('checkbox', { name: 'Assigned to me' })).not.toBeChecked()
  })

  it('checks and unchecks with a click on the box, with Space and with a click on its label', async () => {
    const user = userEvent.setup()
    render(<Checkbox label="Assigned to me" />)
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Assigned to me' })

    await user.click(box)
    const afterClick = box.checked
    // The click left the focus on the box, so Space goes to it.
    await user.keyboard(' ')
    const afterSpace = box.checked
    await user.click(screen.getByText('Assigned to me'))

    expect({ afterClick, afterSpace, afterLabelClick: box.checked }).toEqual({
      afterClick: true,
      afterSpace: false,
      afterLabelClick: true,
    })
  })

  it('has no description without a hint', () => {
    render(<Checkbox label="Internal note" />)

    expect(screen.getByRole('checkbox', { name: 'Internal note' })).not.toHaveAttribute('aria-describedby')
  })

  it('describes the box with its hint, not with a description the consumer passes', () => {
    render(
      <>
        <p id="other-note">Another description.</p>
        <Checkbox label="Internal note" hint="Only staff can see it." aria-describedby="other-note" />
      </>,
    )

    expect(screen.getByRole('checkbox', { name: 'Internal note' })).toHaveAccessibleDescription('Only staff can see it.')
  })

  it('keeps its type and its id when the consumer passes others, so the label stays linked to the box', () => {
    render(
      <Checkbox
        label="Assigned to me"
        // @ts-expect-error the box is always a checkbox, and its label points at the id from useId
        type="radio" id="custom-id"
      />,
    )
    const box = screen.getByLabelText('Assigned to me')

    expect({ type: box.getAttribute('type'), id: box.id === 'custom-id' }).toEqual({ type: 'checkbox', id: false })
  })

  it('passes the other attributes of the input to the box', () => {
    render(<Checkbox label="Assigned to me" name="mine" defaultChecked disabled />)
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Assigned to me' })

    expect({ name: box.getAttribute('name'), checked: box.checked, disabled: box.disabled }).toEqual({
      name: 'mine',
      checked: true,
      disabled: true,
    })
  })

  it("puts the consumer's className on its wrapper, not on the box", () => {
    const { container } = render(<Checkbox label="Assigned to me" className="self-end" />)

    expect({
      wrapper: (container.firstElementChild as HTMLElement).classList.contains('self-end'),
      box: screen.getByRole('checkbox').classList.contains('self-end'),
    }).toEqual({ wrapper: true, box: false })
  })

  it('hides the drawn check mark from assistive technology', () => {
    const { container } = render(<Checkbox label="Assigned to me" />)

    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
  })
})
