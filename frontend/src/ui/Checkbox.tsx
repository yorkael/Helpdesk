import { useId, type InputHTMLAttributes } from 'react'
import { cx } from '../lib/cx'

// The hint is the box's description. TypeScript does not check hyphenated JSX attributes, so leaving out
// aria-describedby here only documents it: what keeps it is that the box's own attributes come after the spread.
type CheckboxProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'id' | 'aria-describedby'> & {
  label: string
  hint?: string
}

// A native checkbox, so it keeps its role, Space and focus; only its look is drawn. In forced colors the
// native box comes back and the drawn check mark is hidden, so the system colors show the state.
export function Checkbox({ label, hint, className, ...props }: CheckboxProps) {
  const id = useId()
  const hintId = `${id}-hint`

  return (
    <div className={cx('flex items-start gap-2', className)}>
      <span className="mt-0.5 grid size-4 shrink-0">
        <input
          {...props}
          type="checkbox"
          id={id}
          // Unlike Input, a consumer's aria-describedby is replaced by the hint's, not added to it.
          aria-describedby={hint ? hintId : undefined}
          className="peer [grid-area:1/1] size-4 cursor-pointer appearance-none rounded-[4px] border border-control-line bg-surface checked:border-primary checked:bg-primary disabled:cursor-not-allowed disabled:opacity-60 forced-colors:appearance-auto"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 16 16"
          className="pointer-events-none invisible [grid-area:1/1] size-4 text-on-primary peer-checked:visible forced-colors:hidden"
        >
          <path d="M4 8.5 7 11.5 12 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <div className="flex flex-col gap-0.5">
        <label htmlFor={id} className="cursor-pointer text-sm font-semibold text-ink">
          {label}
        </label>
        {hint && (
          <p id={hintId} className="text-sm text-muted">
            {hint}
          </p>
        )}
      </div>
    </div>
  )
}
