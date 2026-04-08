import { useId, useState } from 'react';
import introductionImg from '@/assets/home/introduction.webp';
import staffImg from '@/assets/home/staff.webp';
import projectImg from '@/assets/home/project.webp';
import hrImg from '@/assets/home/hr.webp';
import adminImg from '@/assets/home/admin.webp';
import diffImg from '@/assets/home/diff.webp';
import aiImg from '@/assets/home/ai.webp';
import logoImg from '@/assets/home/logo.svg';

const TABS = [
  { id: 'staff' as const, label: 'Individual contributor' },
  { id: 'project' as const, label: 'Project lead' },
  { id: 'hr' as const, label: 'Operations' },
  { id: 'admin' as const, label: 'Leadership' },
];

/**
 * Long-scroll marketing sections from legacy `saas-weblogin` / `home.email`
 * (grid, peach header, role carousel). Copy is localized to English for v2.
 */
export function MarketingLanding() {
  const [tabId, setTabId] = useState<(typeof TABS)[number]['id']>('staff');
  const baseId = useId();

  return (
    <>
      <section className="antbim-home-section-header">
        <div className="antbim-home-section-header-logo">
          <img src={logoImg} alt="aim.link" />
        </div>
        <div className="antbim-home-section-container">
          <div className="antbim-home-section-header-content">
            <h1>A smarter way to work</h1>
            <p>
              Connect day-to-day execution to strategy—clarity for teams, visibility for leaders, and
              less friction from plan to delivery.
            </p>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-picture">
        <div className="antbim-home-section-container">
          <div className="antbim-home-section-picture-content">
            <div className="antbim-home-section-picture-content-img">
              <img src={introductionImg} alt="" />
            </div>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-functionTitle">
        <div className="antbim-home-section-container antbim-home-section-container-instruction">
          <div className="antbim-home-section-functionTitle-content">
            <h2>How different roles use the platform</h2>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-function">
        <div className="antbim-home-section-container antbim-home-section-container-instruction">
          <div className="antbim-home-section-function-content">
            <div className="antbim-home-section-function-slides">
              {TABS.map((t) => (
                <input
                  key={t.id}
                  name="role-control"
                  id={`${baseId}-${t.id}`}
                  type="radio"
                  checked={tabId === t.id}
                  onChange={() => setTabId(t.id)}
                  aria-label={t.label}
                />
              ))}
              <div className="antbim-home-section-function-slides-tab">
                {TABS.map((t) => (
                  <label key={t.id} htmlFor={`${baseId}-${t.id}`}>
                    {t.label}
                  </label>
                ))}
              </div>
              <select
                className="antbim-home-section-function-slides-select login-native-select"
                value={tabId}
                aria-label="Role"
                onChange={(e) =>
                  setTabId(e.target.value as (typeof TABS)[number]['id'])
                }
              >
                {TABS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
              <ul className="antbim-home-section-function-slides-content">
                <li className="antbim-home-section-function-slide">
                  <div className="antbim-home-section-function-slide-img">
                    <img src={staffImg} alt="" />
                  </div>
                  <ul>
                    <li>See all personal work in one place</li>
                    <li>Track task progress without chasing status</li>
                    <li>Reduce cognitive load and hand-offs</li>
                  </ul>
                </li>
                <li className="antbim-home-section-function-slide">
                  <div className="antbim-home-section-function-slide-img">
                    <img src={projectImg} alt="" />
                  </div>
                  <ul>
                    <li>Structured view of projects you own</li>
                    <li>Spot delays and risks early</li>
                    <li>Customize views to how you work</li>
                  </ul>
                </li>
                <li className="antbim-home-section-function-slide">
                  <div className="antbim-home-section-function-slide-img">
                    <img src={hrImg} alt="" />
                  </div>
                  <ul>
                    <li>Clearer operational and financial signals</li>
                    <li>Budget and spend visibility per initiative</li>
                    <li>Real-time health of portfolios</li>
                  </ul>
                </li>
                <li className="antbim-home-section-function-slide">
                  <div className="antbim-home-section-function-slide-img">
                    <img src={adminImg} alt="" />
                  </div>
                  <ul className="antbim-home-section-function-slide-list">
                    <li>Rich reporting and extensions</li>
                    <li>Leadership dashboards out of the box</li>
                    <li>Data-backed decisions, faster</li>
                  </ul>
                </li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-diffTitle">
        <div className="antbim-home-section-container antbim-home-section-container-instruction">
          <div className="antbim-home-section-diffTitle-content">
            <h2>What sets us apart</h2>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-diff">
        <div className="antbim-home-section-container antbim-home-section-container-instruction">
          <div className="antbim-home-section-diff-content">
            <h3>Project-centric operations</h3>
            <p>
              Aim.link helps project-driven teams manage workflows and cost with connected,
              real-time information—so decisions are faster and delivery is more predictable.
            </p>
            <p>
              Standardize how work flows, centralize collaboration, and tighten the link between
              delivery and financial outcomes.
            </p>
          </div>
          <div className="antbim-home-section-diff-content">
            <div className="antbim-home-section-diff-content-img">
              <img src={diffImg} alt="" />
            </div>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-aiTitle">
        <div className="antbim-home-section-container antbim-home-section-container-instruction">
          <div className="antbim-home-section-aiTitle-content">
            <h2>AI that amplifies your team</h2>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-ai">
        <div className="antbim-home-section-container antbim-home-section-container-instruction">
          <div className="antbim-home-section-ai-content">
            <h3>AI project assistant</h3>
            <p>Draft an initial plan and scaffold work breakdowns in minutes—not days.</p>
            <h3>AI reporting</h3>
            <p>Generate status summaries so teams spend less time formatting and more time shipping.</p>
          </div>
          <div className="antbim-home-section-ai-content">
            <div className="antbim-home-section-ai-content-img">
              <img src={aiImg} alt="" />
            </div>
          </div>
        </div>
      </section>

      <section className="antbim-home-section-bottom">
        <div className="antbim-home-section-container">
          <div className="antbim-home-section-bottom-content">
            <h2>A project platform for teams of any size</h2>
          </div>
        </div>
      </section>
    </>
  );
}
