(() => {
  'use strict';

  /* =====================================================================
     Settings
     ===================================================================== */
  const QUESTION_FILE = 'phy101_question_bank.json';
  const COURSE = 'PHY101';
  const TEST_SIZE = 50;
  const TEST_SECONDS = 25 * 60;
  const MARKS_PER_QUESTION = 2;
  const TOTAL_MARKS = TEST_SIZE * MARKS_PER_QUESTION; // 100
  const LETTERS = ['A', 'B', 'C', 'D'];

  const GRADES = [
    { min: 80, remark: 'Excellent' },
    { min: 70, remark: 'Very Good' },
    { min: 60, remark: 'Good' },
    { min: 50, remark: 'Fair' },
    { min: 0, remark: 'Needs Improvement' },
  ];

  /* =====================================================================
     Small helpers
     ===================================================================== */
  const $ = (id) => document.getElementById(id);
  const supabaseClient = window.PHY101_SUPABASE.client;
  const supabaseConfigError = window.PHY101_SUPABASE.error;

  // Build DOM nodes with textContent only, so question text is never parsed as HTML.
  function el(tag, attrs = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === false || value === null || value === undefined) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children);
    return node;
  }

  /* =====================================================================
     Question bank: loading and reading the JSON file
     The reader accepts the usual shapes (a list, a list inside an object,
     or questions grouped by topic) and the usual field names, so the file
     itself never has to be edited or rewritten.
     ===================================================================== */
  const QUESTION_KEYS = ['question', 'question_text', 'questionText', 'text', 'prompt', 'q'];
  const OPTION_LIST_KEYS = ['options', 'choices'];
  const ANSWER_KEYS = ['correct_answer', 'correctAnswer', 'answer', 'correct', 'correct_option', 'correctOption', 'right_answer'];
  const EXPLANATION_KEYS = ['explanation', 'rationale', 'solution', 'reason'];
  const TOPIC_KEYS = ['topic', 'category', 'unit', 'chapter'];
  const WRAPPER_KEYS = ['questions', 'items', 'data', 'bank'];

  function pick(obj, keys) {
    for (const key of keys) {
      const value = obj[key];
      if (value !== undefined && value !== null && value !== '') return value;
    }
    return undefined;
  }

  function looksLikeQuestion(node) {
    return node && typeof node === 'object' && !Array.isArray(node) &&
      typeof pick(node, QUESTION_KEYS) === 'string';
  }

  // Walk the JSON and gather every question object, remembering its topic.
  function collect(node, topic, out) {
    if (Array.isArray(node)) {
      node.forEach((child) => collect(child, topic, out));
      return;
    }
    if (!node || typeof node !== 'object') return;

    if (looksLikeQuestion(node)) {
      const own = pick(node, TOPIC_KEYS);
      out.push({ raw: node, topic: typeof own === 'string' ? own : topic });
      return;
    }

    const label = pick(node, ['topic', 'name', 'title']);
    for (const [key, value] of Object.entries(node)) {
      if (!value || typeof value !== 'object') continue;
      let childTopic = topic;
      if (typeof label === 'string') childTopic = label;
      else if (Number.isNaN(Number(key)) && !WRAPPER_KEYS.includes(key)) childTopic = key;
      collect(value, childTopic, out);
    }
  }

  // "A. text", "B) text" or "(C) text" on all four options -> remove the prefix.
  function stripLetterPrefixes(options) {
    const pattern = (letter) => new RegExp('^\\(?' + letter + '[.)]\\s*', 'i');
    const allPrefixed = options.length === 4 &&
      options.every((text, i) => pattern(LETTERS[i]).test(text));
    return allPrefixed ? options.map((text, i) => text.replace(pattern(LETTERS[i]), '')) : options;
  }

  function readOptions(raw) {
    const list = pick(raw, OPTION_LIST_KEYS);
    let options;

    if (Array.isArray(list)) {
      options = list.map((item) => {
        if (item && typeof item === 'object') return String(pick(item, ['text', 'label', 'value']) ?? '');
        return String(item ?? '');
      });
    } else if (list && typeof list === 'object') {
      options = LETTERS.map((L) => list[L] ?? list[L.toLowerCase()] ?? '');
    } else {
      options = LETTERS.map((L) =>
        pick(raw, [L, L.toLowerCase(), 'option' + L, 'option_' + L.toLowerCase(), 'option' + L.toLowerCase(), 'opt' + L]) ?? '');
    }
    return stripLetterPrefixes(options.map((text) => String(text).trim()));
  }

  // Returns 0-3, or -1 when the answer cannot be matched to an option.
  function readCorrectIndex(raw, options) {
    const value = pick(raw, ANSWER_KEYS);
    if (typeof value !== 'string') return -1;
    const text = value.trim();

    if (/^[A-Da-d]$/.test(text)) return LETTERS.indexOf(text.toUpperCase());

    const sameText = options.findIndex((o) => o.toLowerCase() === text.toLowerCase());
    if (sameText !== -1) return sameText;

    const prefixed = text.match(/^\(?([A-Da-d])[.)]/) || text.match(/^option\s+([A-Da-d])\b/i);
    if (prefixed) return LETTERS.indexOf(prefixed[1].toUpperCase());

    return -1;
  }

  function normalizeQuestion(raw, topic) {
    const text = String(pick(raw, QUESTION_KEYS) ?? '').trim();
    const options = readOptions(raw);
    const correct = readCorrectIndex(raw, options);
    const explanation = pick(raw, EXPLANATION_KEYS);

    const problems = [];
    if (!text) problems.push('question text');
    if (options.length !== 4 || options.some((o) => !o)) problems.push('four answer options');
    if (correct < 0) problems.push('a correct answer that matches A, B, C or D');

    return {
      problems,
      question: {
        text,
        options,
        correct,
        explanation: typeof explanation === 'string' ? explanation.trim() : '',
        topic: topic || '',
      },
    };
  }

  class DataError extends Error {}

  async function loadBank() {
    let response;
    try {
      response = await fetch(QUESTION_FILE, { cache: 'no-store' });
    } catch (err) {
      throw new DataError('fetch');
    }
    if (!response.ok) throw new DataError('fetch');

    let data;
    try {
      data = await response.json();
    } catch (err) {
      throw new DataError('The question file is not valid JSON.');
    }

    const found = [];
    collect(data, '', found);
    if (found.length === 0) throw new DataError('No questions were found in the question file.');

    const questions = [];
    const problems = [];
    found.forEach(({ raw, topic }, i) => {
      const result = normalizeQuestion(raw, topic);
      if (result.problems.length) problems.push(`Question ${i + 1} needs ${result.problems.join(' and ')}.`);
      else questions.push(result.question);
    });

    if (problems.length) {
      const shown = problems.slice(0, 3).join(' ');
      const more = problems.length > 3 ? ` (${problems.length - 3} more.)` : '';
      throw new DataError(`The question file has problems. ${shown}${more}`);
    }
    if (questions.length < TEST_SIZE) {
      throw new DataError(`The question file has ${questions.length} questions. At least ${TEST_SIZE} are needed.`);
    }
    return questions;
  }

  /* =====================================================================
     Random selection
     Partial Fisher-Yates shuffle: every question has the same chance of
     being picked, none is picked twice, and the picked questions come out
     in random order. Answer options are never shuffled.
     ===================================================================== */
  function randomInt(max) {
    const cryptoObj = window.crypto;
    if (cryptoObj && cryptoObj.getRandomValues) {
      const limit = Math.floor(0x100000000 / max) * max; // avoid modulo bias
      const buffer = new Uint32Array(1);
      do { cryptoObj.getRandomValues(buffer); } while (buffer[0] >= limit);
      return buffer[0] % max;
    }
    return Math.floor(Math.random() * max);
  }

  function sampleQuestions(bank, count) {
    const pool = bank.slice();
    for (let i = 0; i < count; i++) {
      const j = i + randomInt(pool.length - i);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    return pool.slice(0, count);
  }

  /* =====================================================================
     State
     ===================================================================== */
  const state = {
    bank: null,
    name: '',
    phone: '',
    questions: [],   // the 50 questions of the current test
    answers: [],     // chosen option index per question, or null
    flagged: [],     // difficult questions marked for review
    current: 0,
    phase: 'welcome', // welcome | exam | submitting | results
    filter: 'all',
    remainingSeconds: TEST_SECONDS,
    timerId: null,
  };

  const isAnswered = (i) => state.answers[i] !== null;
  const answeredCount = () => state.answers.filter((a) => a !== null).length;

  function statusOf(i) {
    const choice = state.answers[i];
    if (choice === null) return 'unanswered';
    return choice === state.questions[i].correct ? 'correct' : 'incorrect';
  }

  /* =====================================================================
     Views
     ===================================================================== */
  const views = {
    welcome: $('view-welcome'),
    exam: $('view-exam'),
    results: $('view-results'),
  };

  function showView(name, focusId) {
    state.phase = name;
    Object.entries(views).forEach(([key, node]) => { node.hidden = key !== name; });
    window.scrollTo(0, 0);
    if (focusId) $(focusId).focus({ preventScroll: true });
  }

  /* =====================================================================
     Welcome
     ===================================================================== */
  const nameInput = $('student-name');
  const nameError = $('name-error');
  const phoneInput = $('student-phone');
  const phoneError = $('phone-error');
  const startBtn = $('start-btn');
  const loadStatus = $('load-status');

  function setNameError(message) {
    nameError.hidden = !message;
    if (message) nameError.textContent = message;
    nameInput.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function setPhoneError(message) {
    phoneError.hidden = !message;
    if (message) phoneError.textContent = message;
    phoneInput.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function showLoadError(err) {
    loadStatus.className = 'status error';
    loadStatus.replaceChildren();
    if (err instanceof DataError && err.message !== 'fetch') {
      loadStatus.textContent = err.message;
      return;
    }
    loadStatus.append(
      `Could not load ${QUESTION_FILE}. Put it in the same folder as index.html and open the app through a local server, for example by running `,
      el('code', { text: 'python3 -m http.server' }),
      ' in that folder. Opening index.html directly will not work.'
    );
  }

  async function init() {
    try {
      state.bank = await loadBank();
      if (!supabaseClient) {
        loadStatus.className = 'status error';
        loadStatus.textContent = supabaseConfigError;
        return;
      }
      loadStatus.textContent = '';
      loadStatus.hidden = true;
      startBtn.disabled = false;
    } catch (err) {
      showLoadError(err);
    }
  }

  nameInput.addEventListener('input', () => setNameError(''));
  phoneInput.addEventListener('input', () => setPhoneError(''));

  $('start-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!state.bank) return;
    const name = nameInput.value.replace(/\s+/g, ' ').trim();
    const phone = phoneInput.value.trim();
    if (!name) {
      setNameError('Enter your name to start the test.');
      nameInput.focus();
      return;
    }
    setNameError('');
    const phoneDigits = phone.replace(/\D/g, '');
    if (!/^\+?[0-9\s().-]+$/.test(phone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
      setPhoneError('Enter a valid phone number with 7 to 15 digits.');
      phoneInput.focus();
      return;
    }
    setPhoneError('');
    startTest(name, phone);
  });

  async function saveSubmission(submission) {
    if (!supabaseClient) throw new Error(supabaseConfigError);
    let error;
    try {
      ({ error } = await supabaseClient.from('submissions').insert({
        name: submission.name,
        phone: submission.phone,
        score: submission.score,
        total: submission.total,
      }));
    } catch (err) {
      throw new Error(err.message);
    }
    if (error) throw new Error(error.message);
  }

  /* =====================================================================
     Exam
     ===================================================================== */
  const paletteEl = $('palette');
  const optionsEl = $('options');
  const prevBtn = $('prev-btn');
  const nextBtn = $('next-btn');
  const flagBtn = $('flag-btn');

  function shuffleQuestionOptions(question) {
    const paired = question.options.map((text, index) => ({ text, index }));
    for (let i = paired.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [paired[i], paired[j]] = [paired[j], paired[i]];
    }
    return {
      ...question,
      options: paired.map((item) => item.text),
      correct: paired.findIndex((item) => item.index === question.correct),
    };
  }

  function startTest(name, phone) {
    state.name = name;
    state.phone = phone;
    state.questions = sampleQuestions(state.bank, TEST_SIZE).map(shuffleQuestionOptions);
    state.answers = new Array(TEST_SIZE).fill(null);
    state.flagged = new Array(TEST_SIZE).fill(false);
    state.current = 0;
    state.filter = 'all';
    state.remainingSeconds = TEST_SECONDS;

    $('meta-name').textContent = name;
    $('meta-total').textContent = String(TEST_SIZE);
    $('exam-timer').textContent = '25:00';
    startTimer();

    renderPalette();
    showView('exam');
    goTo(0);
  }

  function renderPalette() {
    paletteEl.replaceChildren(
      ...state.questions.map((_, i) =>
        el('button', { type: 'button', class: 'pal-btn', 'data-index': i, text: String(i + 1) }))
    );
  }

  function updatePalette() {
    [...paletteEl.children].forEach((btn, i) => {
      const answered = isAnswered(i);
      const current = i === state.current;
      btn.classList.toggle('is-answered', answered);
      btn.classList.toggle('is-current', current);
      btn.classList.toggle('is-flagged', state.flagged[i]);
      btn.setAttribute('aria-label', `Question ${i + 1}, ${answered ? 'answered' : 'not answered'}${state.flagged[i] ? ', flagged' : ''}${current ? ', current question' : ''}`);
      if (current) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
    $('meta-answered').textContent = `${answeredCount()} of ${TEST_SIZE}`;
  }

  function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainder = seconds % 60;
    return `${minutes}:${String(remainder).padStart(2, '0')}`;
  }

  function stopTimer() {
    if (state.timerId !== null) {
      window.clearInterval(state.timerId);
      state.timerId = null;
    }
  }

  function startTimer() {
    stopTimer();
    state.timerId = window.setInterval(() => {
      if (state.phase !== 'exam') {
        stopTimer();
        return;
      }
      state.remainingSeconds -= 1;
      $('exam-timer').textContent = formatTime(Math.max(0, state.remainingSeconds));
      if (state.remainingSeconds <= 0) {
        stopTimer();
        submitTest();
      }
    }, 1000);
  }

  function renderQuestion() {
    const i = state.current;
    const question = state.questions[i];

    $('q-heading').textContent = `Question ${i + 1} of ${TEST_SIZE}`;
    $('q-text').textContent = question.text;
    flagBtn.classList.toggle('flagged', state.flagged[i]);
    flagBtn.setAttribute('aria-pressed', state.flagged[i] ? 'true' : 'false');
    flagBtn.textContent = state.flagged[i] ? 'Flagged - remove' : 'Flag for review';

    optionsEl.replaceChildren(
      ...question.options.map((text, k) => {
        const id = `option-${k}`;
        const selected = state.answers[i] === k;
        const input = el('input', { type: 'radio', name: 'answer', id, value: k });
        input.checked = selected;
        return el('label', { class: selected ? 'option selected' : 'option', for: id },
          input,
          el('span', { class: 'letter', 'aria-hidden': 'true', text: LETTERS[k] }),
          el('span', { class: 'option-text' },
            el('span', { class: 'sr-only', text: `Option ${LETTERS[k]}: ` }),
            document.createTextNode(text)));
      })
    );

    prevBtn.disabled = i === 0;
    nextBtn.disabled = i === TEST_SIZE - 1;
  }

  function goTo(index) {
    if (state.phase !== 'exam') return;
    state.current = Math.min(Math.max(index, 0), TEST_SIZE - 1);
    renderQuestion();
    updatePalette();
    window.scrollTo(0, 0);
    $('q-heading').focus({ preventScroll: true });
  }

  optionsEl.addEventListener('change', (event) => {
    if (state.phase !== 'exam' || event.target.name !== 'answer') return;
    state.answers[state.current] = Number(event.target.value);
    [...optionsEl.children].forEach((label, k) => {
      label.classList.toggle('selected', k === state.answers[state.current]);
    });
    updatePalette();
  });

  paletteEl.addEventListener('click', (event) => {
    const btn = event.target.closest('.pal-btn');
    if (btn) goTo(Number(btn.dataset.index));
  });
  prevBtn.addEventListener('click', () => goTo(state.current - 1));
  nextBtn.addEventListener('click', () => goTo(state.current + 1));
  flagBtn.addEventListener('click', () => {
    if (state.phase !== 'exam') return;
    state.flagged[state.current] = !state.flagged[state.current];
    renderQuestion();
    updatePalette();
  });

  // Warn before the page is closed or refreshed in the middle of a test.
  window.addEventListener('beforeunload', (event) => {
    if (state.phase !== 'exam' && state.phase !== 'submitting') return;
    event.preventDefault();
    event.returnValue = '';
  });

  /* =====================================================================
     Submission
     ===================================================================== */
  const dialog = $('confirm-dialog');

  function askToSubmit() {
    if (state.phase !== 'exam') return;
    const unanswered = TEST_SIZE - answeredCount();

    const title = unanswered > 0 ? 'Some questions are unanswered' : 'Submit your test?';
    const text = unanswered > 0
      ? `You have ${unanswered} unanswered ${unanswered === 1 ? 'question' : 'questions'}. You can go back and answer ${unanswered === 1 ? 'it' : 'them'}, or submit now. You cannot change your answers after you submit.`
      : 'You have answered every question. You cannot change your answers after you submit.';
    const confirmLabel = unanswered > 0 ? 'Submit anyway' : 'Submit test';

    if (typeof dialog.showModal !== 'function') {
      // Very old browsers: fall back to a plain confirmation box.
      if (window.confirm(`${title}\n\n${text}`)) submitTest();
      return;
    }

    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    $('confirm-submit').textContent = confirmLabel;
    dialog.returnValue = '';
    dialog.showModal();
  }

  dialog.addEventListener('close', () => {
    if (dialog.returnValue === 'submit') submitTest();
  });
  $('submit-btn').addEventListener('click', askToSubmit);

  async function submitTest() {
    if (state.phase !== 'exam') return;
    state.phase = 'submitting';
    stopTimer();
    const counts = tally();
    const score = counts.correct * MARKS_PER_QUESTION;
    const submissionStatus = $('submission-status');
    submissionStatus.hidden = false;
    submissionStatus.className = 'status';
    try {
      await saveSubmission({
        name: state.name,
        phone: state.phone,
        score,
        total: TOTAL_MARKS,
      });
      submissionStatus.textContent = 'Your submission has been saved to the shared database.';
    } catch (err) {
      submissionStatus.classList.add('error');
      submissionStatus.textContent = `Your submission could not be saved to Supabase: ${err.message}`;
    }
    renderResults();
    showView('results', 'results-title');
  }

  /* =====================================================================
     Results
     ===================================================================== */
  function gradeFor(percent) {
    return GRADES.find((grade) => percent >= grade.min).remark;
  }

  function tally() {
    const counts = { correct: 0, incorrect: 0, unanswered: 0 };
    state.questions.forEach((_, i) => { counts[statusOf(i)] += 1; });
    return counts;
  }

  function renderResults() {
    const counts = tally();
    const score = counts.correct * MARKS_PER_QUESTION;
    const percent = Math.round((score / TOTAL_MARKS) * 1000) / 10;

    $('res-name').textContent = state.name;
    $('res-total').textContent = String(TEST_SIZE);
    $('res-score').textContent = String(score);
    $('res-out').textContent = `/ ${TOTAL_MARKS}`;
    $('res-percent').textContent = `${percent}%`;
    $('res-remark').textContent = gradeFor(percent);
    $('res-correct').textContent = String(counts.correct);
    $('res-incorrect').textContent = String(counts.incorrect);
    $('res-unanswered').textContent = String(counts.unanswered);

    const [segCorrect, segIncorrect, segUnanswered] = $('res-bar').children;
    segCorrect.style.width = `${(counts.correct / TEST_SIZE) * 100}%`;
    segIncorrect.style.width = `${(counts.incorrect / TEST_SIZE) * 100}%`;
    segUnanswered.style.width = `${(counts.unanswered / TEST_SIZE) * 100}%`;

    renderFilters(counts);
    renderReview();
  }

  /* =====================================================================
     Answer review
     ===================================================================== */
  const STATUS_LABEL = { correct: 'Correct', incorrect: 'Incorrect', unanswered: 'Unanswered' };

  function renderFilters(counts) {
    const filters = [
      ['all', `All (${TEST_SIZE})`],
      ['correct', `Correct (${counts.correct})`],
      ['incorrect', `Incorrect (${counts.incorrect})`],
      ['unanswered', `Unanswered (${counts.unanswered})`],
    ];
    $('filters').replaceChildren(
      ...filters.map(([key, label]) =>
        el('button', {
          type: 'button',
          class: 'filter-btn',
          'data-filter': key,
          'aria-pressed': state.filter === key ? 'true' : 'false',
          text: label,
        }))
    );
  }

  function reviewOption(question, choice, k) {
    const isCorrect = k === question.correct;
    const isChosen = k === choice;
    const classes = isCorrect ? 'is-correct' : (isChosen ? 'is-wrong' : '');

    const tags = [];
    if (isChosen) tags.push(el('span', { class: 'tag', text: 'Your answer' }));
    if (isCorrect) tags.push(el('span', { class: 'tag', text: 'Correct answer' }));

    return el('li', { class: classes },
      el('span', { class: 'letter', 'aria-hidden': 'true', text: LETTERS[k] }),
      el('div', { class: 'option-text' },
        el('span', { class: 'sr-only', text: `Option ${LETTERS[k]}: ` }),
        document.createTextNode(question.options[k]),
        tags.length ? el('div', { class: 'tags' }, ...tags) : ''));
  }

  function reviewItem(i) {
    const question = state.questions[i];
    const choice = state.answers[i];
    const status = statusOf(i);
    const correctText = `${LETTERS[question.correct]}. ${question.options[question.correct]}`;
    const chosenText = choice === null ? 'Not answered' : `${LETTERS[choice]}. ${question.options[choice]}`;

    const children = [
      el('div', { class: 'review-head' },
        el('span', { class: 'review-num', text: `Question ${i + 1}` }),
        question.topic ? el('span', { class: 'review-topic', text: question.topic }) : '',
        el('span', { class: `badge ${status}`, text: STATUS_LABEL[status] })),
      el('p', { class: 'review-q', text: question.text }),
      el('ul', { class: 'rev-options' }, ...question.options.map((_, k) => reviewOption(question, choice, k))),
      el('dl', { class: 'answer-summary' },
        el('div', {},
          el('dt', { text: 'Your answer:' }),
          el('dd', { class: status === 'correct' ? 'ok' : (status === 'incorrect' ? 'no' : ''), text: chosenText })),
        el('div', {},
          el('dt', { text: 'Correct answer:' }),
          el('dd', { class: 'ok', text: correctText }))),
    ];

    if (question.explanation) {
      children.push(el('div', { class: 'explanation' },
        el('strong', { text: 'Explanation' }),
        el('p', { text: question.explanation })));
    }
    return el('li', { class: `review-item ${status}` }, ...children);
  }

  function renderReview() {
    const items = [];
    state.questions.forEach((_, i) => {
      if (state.filter === 'all' || statusOf(i) === state.filter) items.push(reviewItem(i));
    });
    $('review-list').replaceChildren(
      ...(items.length ? items : [el('li', { class: 'review-empty', text: 'No questions in this group.' })])
    );
  }

  $('filters').addEventListener('click', (event) => {
    const btn = event.target.closest('.filter-btn');
    if (!btn) return;
    state.filter = btn.dataset.filter;
    [...$('filters').children].forEach((b) => {
      b.setAttribute('aria-pressed', b === btn ? 'true' : 'false');
    });
    renderReview();
  });

  $('new-test-btn').addEventListener('click', () => {
    stopTimer();
    nameInput.value = state.name;
    phoneInput.value = state.phone;
    setNameError('');
    setPhoneError('');
    showView('welcome', 'student-name');
  });

  /* =====================================================================
     Go
     ===================================================================== */
  init();
})();
