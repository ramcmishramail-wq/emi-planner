import { useRef, type MouseEvent } from 'react';

export type ToolId =
  | 'plan'
  | 'check'
  | 'switch'
  | 'debts'
  | 'cant-pay'
  | 'deposit'
  | 'compare'
  | 'no-cost'
  | 'education'
  | 'gold'
  | 'insurance'
  | 'fixed'
  | 'afford'
  | 'rent'
  | 'subsidy'
  | 'build'
  | 'overdraft';

interface Tool {
  id: ToolId;
  name: string;
  about: string;
}

const GROUPS: readonly { name: string; tools: readonly Tool[] }[] = [
  {
    name: 'I have a loan',
    tools: [
      { id: 'plan', name: 'Plan', about: 'See what paying extra or a new rate does to it.' },
      {
        id: 'check',
        name: 'Check statement',
        about: 'Find out if your bank charged more interest than agreed.',
      },
      {
        id: 'switch',
        name: 'Switch lender',
        about: 'See if moving to a cheaper lender is worth the fees.',
      },
      { id: 'debts', name: 'Clear debts', about: 'Find the fastest way out of several debts.' },
      {
        id: 'cant-pay',
        name: 'Can’t pay an EMI',
        about: 'See what a break costs, what happens if you miss EMIs, and what to do first.',
      },
      {
        id: 'deposit',
        name: 'Break an FD',
        about: 'See if it pays to break a fixed deposit, or if a loan on it is cheaper.',
      },
    ],
  },
  {
    name: 'I am taking a loan',
    tools: [
      {
        id: 'compare',
        name: 'Compare loans',
        about: 'Compare what offers really cost, with fees and tax.',
      },
      { id: 'no-cost', name: 'No-cost EMI', about: 'See what a “no-cost” offer really costs.' },
      {
        id: 'education',
        name: 'Education loan',
        about: 'See what you will owe after the course, and how to owe less.',
      },
      {
        id: 'gold',
        name: 'Gold loan',
        about: 'See how much you can get, and how far the price of gold can fall.',
      },
      {
        id: 'insurance',
        name: 'Loan insurance',
        about: 'See what the bank’s insurance costs, against a term plan of your own.',
      },
      {
        id: 'fixed',
        name: 'Fixed or floating',
        about: 'See how far rates have to rise for a fixed one to win.',
      },
    ],
  },
  {
    name: 'I want a home',
    tools: [
      {
        id: 'afford',
        name: 'Afford a home',
        about: 'Find the highest price your income and savings can reach.',
      },
      { id: 'rent', name: 'Rent or buy', about: 'See which leaves you with more, year by year.' },
      {
        id: 'subsidy',
        name: 'PMAY subsidy',
        about: 'See if the government pays part of your loan, and how to keep it.',
      },
      {
        id: 'build',
        name: 'Home being built',
        about: 'Plan a loan that the bank releases in stages.',
      },
      {
        id: 'overdraft',
        name: 'Overdraft loan',
        about: 'See if a home loan that holds your savings is worth its higher rate.',
      },
    ],
  },
];

const TOOLS = GROUPS.flatMap((group) => group.tools);
export const TOOL_IDS = TOOLS.map((tool) => tool.id) as [ToolId, ...ToolId[]];
export const nameOf = (id: ToolId): string => TOOLS.find((tool) => tool.id === id)?.name ?? '';

/** Links to every tool: all in view on a wide screen, or in a menu where they don't fit. */
export function Tools(props: {
  current: ToolId;
  addressOf: (tool: ToolId) => string;
  go: (tool: ToolId) => void;
}) {
  const { current, addressOf, go } = props;
  const menu = useRef<HTMLDialogElement>(null);
  const linkTo = (id: ToolId) => ({
    href: addressOf(id),
    'aria-current': id === current ? ('page' as const) : undefined,
    onClick: (e: MouseEvent): void => {
      // With one of these keys held down, the browser opens a new tab or window.
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      menu.current?.close();
      go(id);
    },
  });
  return (
    <nav className="tools" aria-label="Tools">
      <div className="tabs">
        {GROUPS.map((group) => (
          <section key={group.name} aria-label={group.name}>
            <p>{group.name}</p>
            <ul>
              {group.tools.map((tool) => (
                <li key={tool.id}>
                  <a {...linkTo(tool.id)}>{tool.name}</a>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <button
        type="button"
        className="open-menu"
        aria-haspopup="dialog"
        onClick={() => menu.current?.showModal()}
      >
        <b>{nameOf(current)}</b> <span>All tools</span>
      </button>
      <dialog
        ref={menu}
        className="menu"
        aria-labelledby="menu-title"
        // A click on the dialog itself, and not on something in it, is one outside its box.
        onClick={(e) => e.target === e.currentTarget && menu.current?.close()}
      >
        <div>
          <div className="row">
            <h2 id="menu-title">What do you want to do?</h2>
            <button type="button" className="quiet" onClick={() => menu.current?.close()}>
              Close
            </button>
          </div>
          {GROUPS.map((group) => (
            <section key={group.name}>
              <h3>{group.name}</h3>
              <ul>
                {group.tools.map((tool) => (
                  <li key={tool.id}>
                    <a {...linkTo(tool.id)}>
                      <b>{tool.name}</b> <span className="note">{tool.about}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </dialog>
    </nav>
  );
}
