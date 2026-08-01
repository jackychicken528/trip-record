import { forwardRef } from 'react';
import { cn } from '@/lib/utils';

/**
 * @typedef {import('react').ButtonHTMLAttributes<HTMLButtonElement> & {
 *   label: string,
 *   active?: boolean,
 *   variant?: 'plain' | 'primary' | 'glass',
 * }} IconButtonProps
 */

const IconButton = forwardRef(
  /**
   * @param {IconButtonProps} props
   * @param {import('react').ForwardedRef<HTMLButtonElement>} ref
   */
  function IconButton({
    label,
    active = false,
    variant = 'plain',
    className = '',
    children,
    ...props
  }, ref) {
    return (
      <button
        ref={ref}
        type="button"
        aria-label={label}
        aria-pressed={props['aria-pressed'] ?? (active ? true : undefined)}
        title={label}
        className={cn(
          'app-control border border-transparent',
          variant === 'primary' && 'app-control-primary shadow-sm',
          variant === 'glass' && 'app-glass',
          active && variant !== 'primary' && 'border-app-accent/35 bg-app-accent/12 text-app-accent',
          className,
        )}
        {...props}
      >
        {children}
      </button>
    );
  },
);

IconButton.displayName = 'IconButton';

export default IconButton;
