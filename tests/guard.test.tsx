// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { Guard } from '../src/ui/Guard.tsx';

afterEach(cleanup);

it('shows the page when nothing is wrong', () => {
  render(<Guard>All good</Guard>);
  expect(screen.getByText('All good')).toBeTruthy();
});

it('offers a way back when the page breaks', () => {
  const Broken = (): never => {
    throw new Error('broken on purpose');
  };
  // React reports the error, which is expected here.
  const report = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  render(
    <Guard>
      <Broken />
    </Guard>,
  );
  expect(screen.getByRole('alert').textContent).toContain('Something went wrong');
  expect(screen.getByRole('button', { name: 'Start again' })).toBeTruthy();
  report.mockRestore();
});
