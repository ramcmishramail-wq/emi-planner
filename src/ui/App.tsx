import { useEffect, useRef, useState, type ComponentType } from 'react';
import { flushSync } from 'react-dom';
import { usePlanner, type Update } from '../state/usePlanner.ts';
import type { PlannerState } from '../state/planner.ts';
import { useTool } from '../state/useTool.ts';
import { AffordTab } from './AffordTab.tsx';
import { CantPayTab } from './CantPayTab.tsx';
import { CompareTab } from './CompareTab.tsx';
import { ConstructionTab } from './ConstructionTab.tsx';
import { DebtsTab } from './DebtsTab.tsx';
import { DepositTab } from './DepositTab.tsx';
import { EducationTab } from './EducationTab.tsx';
import { FixedTab } from './FixedTab.tsx';
import { GoldTab } from './GoldTab.tsx';
import { InsuranceTab } from './InsuranceTab.tsx';
import { NoCostTab } from './NoCostTab.tsx';
import { OverdraftTab } from './OverdraftTab.tsx';
import { PlanTab } from './PlanTab.tsx';
import { RentBuyTab } from './RentBuyTab.tsx';
import { StatementTab } from './StatementTab.tsx';
import { SubsidyTab } from './SubsidyTab.tsx';
import { nameOf, TOOL_IDS, Tools, type ToolId } from './Tools.tsx';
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

export const VIEWS: Record<ToolId, ComponentType<TabProps & VisitProps>> = {
  plan: PlanTab,
  check: StatementTab,
  switch: TransferTab,
  debts: DebtsTab,
  'cant-pay': CantPayTab,
  deposit: DepositTab,
  compare: CompareTab,
  'no-cost': NoCostTab,
  education: EducationTab,
  gold: GoldTab,
  insurance: InsuranceTab,
  fixed: FixedTab,
  afford: AffordTab,
  rent: RentBuyTab,
  subsidy: SubsidyTab,
  build: ConstructionTab,
  overdraft: OverdraftTab,
};

export function App() {
  const { state, update, reset, undoReset, visit, link } = usePlanner();
  const { tool, show, addressOf } = useTool(TOOL_IDS);
  const main = useRef<HTMLElement>(null);
  const [statement, setStatement] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const View = VIEWS[tool];

  useEffect(() => {
    document.title = tool === 'plan' ? 'EMI Planner' : `${nameOf(tool)} · EMI Planner`;
  }, [tool]);

  const toMain = (): void => main.current?.focus({ preventScroll: true });
  /** Shows a tool from the top, and takes the keyboard and screen readers there. */
  const go = (next: ToolId): void => {
    flushSync(() => show(next));
    window.scrollTo(0, 0);
    toMain();
  };
  const props: TabProps & VisitProps = {
    state,
    update,
    statement,
    setStatement,
    openPlan: () => go('plan'),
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
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          // The part of the address after the # is for shared plans.
          e.preventDefault();
          toMain();
        }}
      >
        Skip the menu
      </a>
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
      </header>
      <Tools current={tool} addressOf={addressOf} go={go} />
      <main id="main" ref={main} tabIndex={-1} aria-label={nameOf(tool)}>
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
        <View {...props} />
      </main>
      <footer>
        <p>
          Estimates for planning, not financial advice. Lenders may count days or round differently,
          so check the Key Facts Statement you are given. Your figures stay in this browser.
        </p>
        <p className="links">
          <a href="https://github.com/ramcmishramail-wq/emi-planner">Source code</a>
          <a href="./licenses.txt">Licences</a>
        </p>
      </footer>
    </>
  );
}
