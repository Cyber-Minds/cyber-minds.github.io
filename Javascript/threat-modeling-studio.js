// Threat Modeling Studio: all scenario data and learner work stay in this page.
(function () {
  const STORAGE_KEY = 'cm_threat_modeling_studio_v1';
  const impactScore = {
    low: 1,
    medium: 2,
    high: 3,
    critical: 4,
  };
  const likelihoodScore = { unlikely: 1, possible: 2, likely: 3 };
  const strideNames = {
    S: 'Spoofing',
    T: 'Tampering',
    R: 'Repudiation',
    I: 'Information Disclosure',
    D: 'Denial of Service',
    E: 'Elevation of Privilege',
  };
  const references = [
    {
      id: 'member-api',
      surface: 'Member browser → Web API',
      title: 'A session may be impersonated',
      description:
        'A copied session token could let someone act as a member and view or change that member’s reservations.',
      asset: 'Member identity and account access.',
      stride: 'S',
      mitigation: 'secure-session',
      why:
        'Session credentials represent identity. Protecting them with secure, HttpOnly, SameSite cookies, short lifetimes, and rotation reduces replay and theft impact.',
      mitigationWhy:
        'A protected, short-lived, rotated session makes a copied credential harder to steal or reuse. Authentication should also be rechecked for sensitive actions.',
      options: [
        { id: 'secure-session', label: 'Use secure, HttpOnly, SameSite session cookies with rotation and expiry.' },
        { id: 'server-prices', label: 'Recalculate reservation totals from trusted server-side catalog data.' },
        { id: 'bounded-files', label: 'Limit upload sizes and process files with bounded resources.' },
      ],
    },
    {
      id: 'order-api',
      surface: 'Web API → Order service',
      title: 'A submitted total may be changed',
      description:
        'If the order service trusts a total supplied by the browser, a member could alter the amount attached to a reservation.',
      asset: 'Order integrity and correct charges.',
      stride: 'T',
      mitigation: 'server-prices',
      why:
        'Changing a submitted amount alters business data, so this is Tampering. The source of a browser request is not authoritative.',
      mitigationWhy:
        'The server should derive prices and totals from its trusted catalog and apply validated discounts itself; it must not trust a client-calculated amount.',
      options: [
        { id: 'server-prices', label: 'Calculate totals on the server from trusted item prices and validated discounts.' },
        { id: 'immutable-audit', label: 'Write refund and staff-change events to a protected audit log.' },
        { id: 'scoped-queries', label: 'Scope every order query to the authenticated member or authorized staff role.' },
      ],
    },
    {
      id: 'audit-store',
      surface: 'Order service → Audit store',
      title: 'A refund action may be deniable',
      description:
        'Without attributable, protected records, staff may dispute who initiated a refund or when it was approved.',
      asset: 'Accountability for refunds and staff actions.',
      stride: 'R',
      mitigation: 'immutable-audit',
      why:
        'Repudiation is the inability to establish evidence for an action. It concerns accountability and trustworthy records, not simply changing an order.',
      mitigationWhy:
        'Record the actor, action, target, time, and outcome in access-controlled, tamper-evident logs with retention and monitoring.',
      options: [
        { id: 'immutable-audit', label: 'Keep attributable, access-controlled, tamper-evident audit events.' },
        { id: 'mfa-admin', label: 'Require server-verified staff roles and step-up authentication for refunds.' },
        { id: 'rate-limits', label: 'Apply request quotas and bounded work to expensive operations.' },
      ],
    },
    {
      id: 'order-db',
      surface: 'Web API → Orders database',
      title: 'Another member’s order may be exposed',
      description:
        'A request may include an order identifier. Knowing or changing that identifier must not reveal a different member’s details.',
      asset: 'Private order history and member data.',
      stride: 'I',
      mitigation: 'scoped-queries',
      why:
        'Unauthorized access to another member’s order exposes protected data, which is Information Disclosure. Unpredictable IDs alone do not provide authorization.',
      mitigationWhy:
        'Enforce ownership or staff authorization on the server for every read and write, preferably as part of the database query.',
      options: [
        { id: 'scoped-queries', label: 'Enforce ownership or staff authorization in every server-side order query.' },
        { id: 'secure-session', label: 'Use secure session cookies with rotation and expiry.' },
        { id: 'bounded-files', label: 'Limit upload size and time spent processing each document.' },
      ],
    },
    {
      id: 'upload-flow',
      surface: 'Browser → Document processor',
      title: 'Uploads may exhaust processing capacity',
      description:
        'Large or numerous return-label uploads can consume storage, memory, or processing time and make the service unavailable.',
      asset: 'Availability of member and staff workflows.',
      stride: 'D',
      mitigation: 'bounded-files',
      why:
        'The primary consequence is reduced availability, making Denial of Service the best STRIDE classification for this scenario.',
      mitigationWhy:
        'Enforce size and type limits, quotas, timeouts, and bounded asynchronous processing; isolate processing so one workload cannot exhaust the whole service.',
      options: [
        { id: 'bounded-files', label: 'Enforce size limits, quotas, timeouts, and bounded isolated processing.' },
        { id: 'immutable-audit', label: 'Keep tamper-evident logs for refunds and staff changes.' },
        { id: 'server-prices', label: 'Recalculate reservation totals from trusted catalog data.' },
      ],
    },
    {
      id: 'admin-api',
      surface: 'Member → Staff console',
      title: 'A member may gain staff authority',
      description:
        'If the application trusts a role value supplied by the browser, a member could reach catalog or refund actions reserved for staff.',
      asset: 'Staff-only actions and catalog integrity.',
      stride: 'E',
      mitigation: 'mfa-admin',
      why:
        'Crossing from an ordinary member role to staff capability is Elevation of Privilege. The authorization decision must be made by a trusted server.',
      mitigationWhy:
        'Verify roles against a trusted server-side identity source, deny by default, check authorization on every action, and step up authentication for sensitive staff operations.',
      options: [
        { id: 'mfa-admin', label: 'Verify staff roles server-side, deny by default, and step up authentication for sensitive actions.' },
        { id: 'scoped-queries', label: 'Scope member order queries to their authenticated owner.' },
        { id: 'rate-limits', label: 'Apply quotas and bounded processing to resource-intensive operations.' },
      ],
    },
  ];

  const byId = Object.fromEntries(references.map((item) => [item.id, item]));
  const state = {
    mode: 'guided',
    step: 0,
    guided: {},
    open: [],
    draft: {},
    openDraft: {},
    openReference: references[0].id,
  };

  const $ = (selector) => document.querySelector(selector);
  const modeButtons = [...document.querySelectorAll('[data-mode]')];
  const guidedWorkspace = $('#guidedWorkspace');
  const openWorkspace = $('#openWorkspace');
  const summary = $('#completionSummary');
  const feedback = $('#feedback');
  const openFeedback = $('#openFeedback');
  const form = $('#threatForm');
  const openForm = $('#openThreatForm');

  function showStorageError(message) {
    const notice = $('#storageNotice');
    notice.hidden = false;
    notice.textContent = message;
    $('#saveStatus').textContent = 'Local save unavailable';
  }

  function save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      $('#saveStatus').textContent = 'Progress saved on this device';
    } catch (error) {
      showStorageError(
        `Your browser could not save progress locally (${error.message}). Keep this page open to avoid losing unsaved work.`,
      );
    }
  }

  function load() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      showStorageError(
        `Your browser blocked local progress storage (${error.message}). You can still use the studio, but progress will not resume.`,
      );
      return;
    }
    if (!raw) return;

    try {
      const saved = JSON.parse(raw);
      if (
        saved &&
        typeof saved === 'object' &&
        (saved.mode === 'guided' || saved.mode === 'open')
      ) {
        state.mode = saved.mode;
        state.step = Number.isInteger(saved.step)
          ? Math.max(0, Math.min(references.length - 1, saved.step))
          : 0;
        state.guided = saved.guided && typeof saved.guided === 'object' ? saved.guided : {};
        state.open = Array.isArray(saved.open)
          ? saved.open.filter(
            (entry) => entry && byId[entry.reference] && strideNames[entry.stride],
          )
          : [];
        state.draft = saved.draft && typeof saved.draft === 'object' ? saved.draft : {};
        state.openDraft =
          saved.openDraft && typeof saved.openDraft === 'object' ? saved.openDraft : {};
        state.openReference = byId[saved.openReference] ? saved.openReference : references[0].id;
      }
    } catch (error) {
      showStorageError(
        `Saved progress could not be read (${error.message}). Reset progress to start a clean scenario.`,
      );
    }
  }

  function referenceForStep() {
    return references[state.step];
  }

  function renderMitigations(select, item, selected) {
    select.replaceChildren(new Option('Choose a control', ''));
    item.options.forEach((option) => {
      select.add(new Option(option.label, option.id));
    });
    if (selected) select.value = selected;
  }

  function updateModelSelection(activeId) {
    document.querySelectorAll('.model-item').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.surface === activeId));
    });
    const item = byId[activeId];
    if (item) $('#modelSelection').textContent = `Selected focus: ${item.surface}.`;
  }

  function setFieldValue(selector, value, fallback) {
    $(selector).value = value || fallback;
  }

  function renderGuided() {
    const item = referenceForStep();
    const answer = state.guided[item.id] || (state.draft || {});
    $('#stepCount').textContent = `Step ${state.step + 1} of ${references.length} · ${Object.values(state.guided).filter((entry) => entry.checked).length} reviewed`;
    $('#promptSurface').textContent = item.surface;
    $('#promptTitle').textContent = item.title;
    $('#promptDescription').textContent = item.description;
    $('#promptAsset').textContent = `Asset at risk: ${item.asset}`;
    setFieldValue('#threatNote', answer.note, '');
    setFieldValue('#strideChoice', answer.stride, '');
    setFieldValue('#impactChoice', answer.impact, 'medium');
    setFieldValue('#likelihoodChoice', answer.likelihood, 'possible');
    renderMitigations($('#mitigationChoice'), item, answer.mitigation);
    updateModelSelection(item.id);

    const isChecked = Boolean(answer.checked);
    $('#checkThreat').hidden = isChecked;
    $('#nextThreat').hidden = !isChecked;
    feedback.hidden = !isChecked;
    if (isChecked) renderFeedback(feedback, item, answer);
    if (isChecked && state.step === references.length - 1) {
      $('#nextThreat').textContent = 'View completion summary';
    } else {
      $('#nextThreat').textContent = 'Next scenario';
    }
  }

  function renderFeedback(target, item, answer) {
    const classificationCorrect = answer.stride === item.stride;
    const mitigationCorrect = answer.mitigation === item.mitigation;
    target.className = `feedback ${classificationCorrect && mitigationCorrect ? 'is-correct' : 'is-review'}`;
    target.replaceChildren();
    const heading = document.createElement('h4');
    heading.textContent =
      classificationCorrect && mitigationCorrect
        ? 'Strong match to the reference model'
        : 'Compare your choices with the reference model';
    target.append(heading);
    const classification = document.createElement('p');
    classification.textContent = `STRIDE: ${classificationCorrect ? 'Correct' : `Review — ${strideNames[item.stride]}`}. ${item.why}`;
    const mitigation = document.createElement('p');
    mitigation.textContent = `Mitigation: ${mitigationCorrect ? 'Good fit' : 'Choose a control that directly addresses this risk'}. ${item.mitigationWhy}`;
    const recorded = document.createElement('p');
    recorded.textContent = `Recorded priority: ${capitalize(answer.impact)} impact × ${capitalize(answer.likelihood)} likelihood.`;
    target.append(classification, mitigation, recorded);
  }

  function renderOpen() {
    const item = byId[state.openReference];
    const draft = state.openDraft;
    $('#referenceChoice').value = state.openReference;
    $('#openReferenceDescription').textContent =
      `${item.surface}: ${item.description} Reference classification: ${strideNames[item.stride]}.`;
    setFieldValue('#openThreatTitle', draft.title, '');
    setFieldValue('#openThreatNote', draft.note, '');
    setFieldValue('#openStride', draft.stride, '');
    setFieldValue('#openImpact', draft.impact, 'medium');
    setFieldValue('#openLikelihood', draft.likelihood, 'possible');
    renderMitigations($('#openMitigation'), item, draft.mitigation);
    updateModelSelection(item.id);
    renderAnnotations();
  }

  function renderAnnotations() {
    const list = $('#annotationList');
    list.replaceChildren();
    $('#annotationEmpty').hidden = state.open.length > 0;
    state.open.forEach((entry) => {
      const item = byId[entry.reference];
      const row = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = entry.title;
      const details = document.createElement('span');
      details.textContent =
        ` — ${strideNames[entry.stride]}, ${entry.impact} impact, ${entry.likelihood} likelihood; ${entry.classificationCorrect && entry.mitigationCorrect ? 'matches' : 'revisit'} reference for ${item.surface}.`;
      row.append(title, details);
      list.append(row);
    });
  }

  function renderMode() {
    modeButtons.forEach((button) => {
      const active = button.dataset.mode === state.mode;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    });
    guidedWorkspace.hidden = state.mode !== 'guided';
    openWorkspace.hidden = state.mode !== 'open';
    summary.hidden = true;
    if (state.mode === 'guided') renderGuided();
    else renderOpen();
  }

  function getGuidedDraft() {
    const item = referenceForStep();
    return {
      note: $('#threatNote').value.trim(),
      stride: $('#strideChoice').value,
      impact: $('#impactChoice').value,
      likelihood: $('#likelihoodChoice').value,
      mitigation: $('#mitigationChoice').value,
      checked: false,
    };
  }

  function getOpenDraft() {
    return {
      title: $('#openThreatTitle').value,
      note: $('#openThreatNote').value,
      stride: $('#openStride').value,
      impact: $('#openImpact').value,
      likelihood: $('#openLikelihood').value,
      mitigation: $('#openMitigation').value,
    };
  }

  function calculateRisk(entry) {
    return impactScore[entry.impact] * likelihoodScore[entry.likelihood];
  }

  function capitalize(value) {
    return value.charAt(0).toUpperCase() + value.slice(1);
  }

  function renderSummary() {
    const reviewed = references
      .filter((item) => state.guided[item.id] && state.guided[item.id].checked)
      .map((item) => ({ ...state.guided[item.id], item }));
    const passed = reviewed.filter(
      (entry) => entry.stride === entry.item.stride && entry.mitigation === entry.item.mitigation,
    ).length;
    const ordered = reviewed.sort((a, b) => calculateRisk(b) - calculateRisk(a));
    $('#summaryLead').textContent =
      `You reviewed ${reviewed.length} of ${references.length} reference scenarios. The model rewards clear reasoning; a mismatch is a useful review item, not a failed exercise.`;
    const metrics = $('#summaryMetrics');
    metrics.replaceChildren();
    [
      [`${Math.round((reviewed.length / references.length) * 100)}%`, 'Scenario coverage'],
      [`${passed} / ${references.length}`, 'Classification + mitigation matches'],
      [String(reviewed.length), 'Risks prioritized'],
      [String(reviewed.length - passed), 'Risks to revisit'],
    ].forEach(([value, label]) => {
      const card = document.createElement('div');
      card.className = 'summary-metric';
      const strong = document.createElement('strong');
      strong.textContent = value;
      const text = document.createElement('span');
      text.textContent = label;
      card.append(strong, text);
      metrics.append(card);
    });
    const priorities = $('#prioritizedRisks');
    const remaining = $('#remainingRisks');
    priorities.replaceChildren();
    remaining.replaceChildren();
    ordered.forEach((entry) => {
      const risk = calculateRisk(entry);
      const priority = document.createElement('li');
      priority.textContent = `${entry.item.title} — ${entry.impact} impact × ${entry.likelihood} likelihood (score ${risk}).`;
      priorities.append(priority);
      if (entry.stride !== entry.item.stride || entry.mitigation !== entry.item.mitigation) {
        const revisit = document.createElement('li');
        revisit.textContent = `${entry.item.title}: reference is ${strideNames[entry.item.stride]}; ${entry.item.why} ${entry.item.mitigationWhy}`;
        remaining.append(revisit);
      }
    });
    if (remaining.children.length === 0) {
      const item = document.createElement('li');
      item.textContent = 'No reference mismatches. Revisit your likelihood and impact assumptions as the design changes.';
      remaining.append(item);
    }
    summary.hidden = false;
    summary.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  references.forEach((item) => {
    $('#referenceChoice').add(new Option(`${item.surface} — ${item.title}`, item.id));
  });

  modeButtons.forEach((button) => {
    button.addEventListener('click', () => {
      if (state.mode === 'guided') state.draft = getGuidedDraft();
      if (state.mode === 'open') state.openDraft = getOpenDraft();
      state.mode = button.dataset.mode;
      summary.hidden = true;
      save();
      renderMode();
    });
  });

  document.querySelectorAll('.model-item').forEach((button) => {
    button.addEventListener('click', () => {
      if (state.mode === 'guided') {
        const index = references.findIndex((item) => item.id === button.dataset.surface);
        if (index >= 0) {
          state.step = index;
          state.draft = state.guided[references[index].id] || {};
        }
        renderGuided();
      } else {
        state.openReference = button.dataset.surface;
        state.openDraft = {};
        renderOpen();
      }
      save();
    });
  });

  [$('#threatNote'), $('#strideChoice'), $('#impactChoice'), $('#likelihoodChoice'), $('#mitigationChoice')].forEach((control) => {
    control.addEventListener('input', () => {
      state.draft = getGuidedDraft();
      save();
    });
    control.addEventListener('change', () => {
      state.draft = getGuidedDraft();
      save();
    });
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const note = $('#threatNote').value.trim();
    if (note.length < 12) {
      $('#threatNote').setCustomValidity('Add at least 12 characters describing the threat and its effect.');
      $('#threatNote').reportValidity();
      return;
    }
    $('#threatNote').setCustomValidity('');
    if (!form.reportValidity()) return;
    const item = referenceForStep();
    state.guided[item.id] = { ...getGuidedDraft(), checked: true };
    save();
    renderGuided();
  });

  $('#nextThreat').addEventListener('click', () => {
    if (state.step === references.length - 1) {
      renderSummary();
      return;
    }
    state.step += 1;
    state.draft = state.guided[references[state.step].id] || {};
    save();
    renderGuided();
    $('#promptTitle').focus?.();
  });

  $('#referenceChoice').addEventListener('change', () => {
    state.openReference = $('#referenceChoice').value;
    state.openDraft = {};
    save();
    renderOpen();
  });

  [$('#openThreatTitle'), $('#openThreatNote'), $('#openStride'), $('#openImpact'), $('#openLikelihood'), $('#openMitigation')].forEach((control) => {
    control.addEventListener('input', () => {
      state.openDraft = getOpenDraft();
      save();
    });
    control.addEventListener('change', () => {
      state.openDraft = getOpenDraft();
      save();
    });
  });

  openForm.addEventListener('submit', (event) => {
    event.preventDefault();
    if ($('#openThreatNote').value.trim().length < 12) {
      $('#openThreatNote').setCustomValidity('Add at least 12 characters describing the threat and its effect.');
      $('#openThreatNote').reportValidity();
      return;
    }
    $('#openThreatNote').setCustomValidity('');
    if (!openForm.reportValidity()) return;
    const item = byId[state.openReference];
    const entry = {
      ...getOpenDraft(),
      reference: item.id,
      classificationCorrect: $('#openStride').value === item.stride,
      mitigationCorrect: $('#openMitigation').value === item.mitigation,
    };
    state.open.push(entry);
    openFeedback.hidden = false;
    renderFeedback(openFeedback, item, entry);
    renderAnnotations();
    state.openDraft = {};
    $('#openThreatTitle').value = '';
    $('#openThreatNote').value = '';
    $('#openStride').value = '';
    $('#openImpact').value = 'medium';
    $('#openLikelihood').value = 'possible';
    $('#openMitigation').value = '';
    state.openDraft = getOpenDraft();
    save();
  });

  $('#resetProgress').addEventListener('click', () => {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (error) {
      showStorageError(`Saved progress could not be cleared (${error.message}).`);
      return;
    }
    state.mode = 'guided';
    state.step = 0;
    state.guided = {};
    state.open = [];
    state.draft = {};
    state.openDraft = {};
    state.openReference = references[0].id;
    $('#storageNotice').hidden = true;
    $('#saveStatus').textContent = 'Progress reset';
    feedback.hidden = true;
    openFeedback.hidden = true;
    renderMode();
    save();
  });

  $('#reviewAgain').addEventListener('click', () => {
    state.step = 0;
    state.mode = 'guided';
    save();
    renderMode();
    guidedWorkspace.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  load();
  // Restore an unfinished answer draft separately from reviewed answers.
  if (state.mode === 'guided' && state.draft && !state.guided[referenceForStep().id]?.checked) {
    state.guided[referenceForStep().id] = { ...state.draft, checked: false };
  }
  if (state.mode === 'open' && state.openDraft && !byId[state.openReference]) {
    state.openReference = references[0].id;
  }
  renderMode();
  if (references.every((item) => state.guided[item.id] && state.guided[item.id].checked)) {
    renderSummary();
  }
})();
