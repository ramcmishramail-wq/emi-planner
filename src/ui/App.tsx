import { useState, type KeyboardEvent } from 'react';
import { usePlanner, type Update } from '../state/usePlanner.ts';
import type { PlannerState } from '../state/planner.ts';
import { AffordTab } from './AffordTab.tsx';
import { CompareTab } from './CompareTab.tsx';
import { ConstructionTab } from './ConstructionTab.tsx';
import { DebtsTab } from './DebtsTab.tsx';
import { NoCostTab } from './NoCostTab.tsx';
import { PlanTab } from './PlanTab.tsx';
import { RentBuyTab } from './RentBuyTab.tsx';
import { StatementTab } from './StatementTab.tsx';
import { TransferTab } from './TransferTab.tsx';

export interface TabProps {
  state: PlannerState;
  update: Update;
}

/** What tools share for one visit only. */
export interface VisitProps {
  /** The bank statement being checked. Null while the example is shown. */
  statement: string | null;
  setStatement: (text: string | null) => void;
  /** Goes to the tool called Plan. */
  openPlan: () => void;
}

const TABS = [
  { id: 'plan', name: 'Plan', view: PlanTab },
  { id: 'check', name: 'Check statement', view: StatementTab },
  { id: 'switch', name: 'Switch lender', view: TransferTab },
  { id: 'debts', name: 'Clear debts', view: DebtsTab },
  { id: 'compare', name: 'Compare loans', view: CompareTab },
  { id: 'no-cost', name: 'No-cost EMI', view: NoCostTab },
  { id: 'build', name: 'Under construction', view: ConstructionTab },
  { id: 'afford', name: 'Afford a home', view: AffordTab },
  { id: 'rent', name: 'Rent or buy', view: RentBuyTab },
] as const;

export function App() {
  const { state, update, reset, undoReset, visit, link } = usePlanner();
  const [current, setCurrent] = useState(0);
  const [statement, setStatement] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const tab = TABS[current] ?? TABS[0];

  const goTo = (index: number): void => {
    setCurrent(index);
    document.getElementById(`tab-${TABS[index]?.id}`)?.focus();
  };
  const onKey = (e: KeyboardEvent): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (step) goTo((current + step + TABS.length) % TABS.length);
  };
  const props: TabProps & VisitProps = {
    state,
    update,
    statement,
    setStatement,
    openPlan: () => {
      goTo(0);
      window.scrollTo(0, 0);
    },
  };
  const share = async (): Promise<void> => {
    const address = link();
    try {
      await navigator.clipboard.writeText(address);
      setMessage('Link copied. It contains your figures.');
    } catch {
      window.history.replaceState(null, '', address);
      setMessage('Copying is blocked here. The link is now in the address bar.');
    }
    setTimeout(() => setMessage(''), 6000);
  };

  return (
    <>
      <header>
        <div className="top">
          <h1>EMI Planner</h1>
          <div className="actions">
            <span role="status" className="note">
              {message || (undoReset && 'Everything is back to the example.')}
            </span>
            <button type="button" onClick={() => void share()}>
              Copy link
            </button>
            {undoReset ? (
              <button type="button" onClick={undoReset}>
                Undo reset
              </button>
            ) : (
              <button type="button" onClick={reset}>
                Reset
              </button>
            )}
          </div>
        </div>
        <div className="tabs" role="tablist" aria-label="Tools" onKeyDown={onKey}>
          {TABS.map((t, i) => (
            <button
              key={t.id}
              id={`tab-${t.id}`}
              type="button"
              role="tab"
              aria-selected={i === current}
              aria-controls="panel"
              tabIndex={i === current ? 0 : -1}
              onClick={(e) => {
                setCurrent(i);
                e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center' });
              }}
            >
              {t.name}
            </button>
          ))}
        </div>
      </header>
      <main>
        {visit && (
          <section className="card visit" aria-label="Shared plan">
            <p>
              <b>This plan came from a link.</b> You can change it, but it is not saved on this
              device.
            </p>
            <button type="button" onClick={visit.keep}>
              Save as my plan
            </button>
            <button type="button" onClick={visit.leave}>
              Go to my own plan
            </button>
          </section>
        )}
        <div id="panel" className="panel" role="tabpanel" aria-labelledby={`tab-${tab.id}`}>
          <tab.view {...props} />
        </div>
      </main>
      <footer>
        <p>
          Estimates for planning, not financial advice. Lenders may count days or round differently,
          so check the Key Facts Statement you are given. Your figures stay in this browser.
        </p>
      </footer>
    </>
  );
}
