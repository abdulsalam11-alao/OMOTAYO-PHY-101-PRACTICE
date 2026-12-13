(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const { client: supabaseClient, error: supabaseConfigError } = window.PHY101_SUPABASE;

  async function renderDashboard() {
    const status = $('admin-status');
    const list = $('submission-list');
    const loginForm = $('admin-login-form');
    const submissionsPanel = $('admin-submissions');
    const refreshButton = $('admin-refresh-btn');
    const signOutButton = $('admin-signout-btn');
    list.replaceChildren();
    status.className = 'status';
    status.textContent = '';
    loginForm.hidden = true;
    submissionsPanel.hidden = true;
    refreshButton.hidden = true;
    signOutButton.hidden = true;

    if (!supabaseClient) {
      status.classList.add('error');
      status.textContent = supabaseConfigError;
      return;
    }

    let sessionData;
    let sessionError;
    try {
      ({ data: sessionData, error: sessionError } = await supabaseClient.auth.getSession());
    } catch (err) {
      status.classList.add('error');
      status.textContent = `Could not check the admin session: ${err.message}`;
      loginForm.hidden = false;
      return;
    }
    if (sessionError) {
      status.classList.add('error');
      status.textContent = `Could not check the admin session: ${sessionError.message}`;
      loginForm.hidden = false;
      return;
    }
    if (!sessionData.session) {
      loginForm.hidden = false;
      return;
    }

    submissionsPanel.hidden = false;
    refreshButton.hidden = false;
    signOutButton.hidden = false;
    status.textContent = 'Loading submissions…';
    let submissions;
    let error;
    try {
      ({ data: submissions, error } = await supabaseClient
        .from('submissions')
        .select('id, name, phone, score, total, submitted_at')
        .order('submitted_at', { ascending: false }));
    } catch (err) {
      status.classList.add('error');
      status.textContent = `Could not load submissions: ${err.message}`;
      return;
    }
    if (error) {
      status.classList.add('error');
      status.textContent = `Could not load submissions: ${error.message}`;
      return;
    }

    status.textContent = `${submissions.length} ${submissions.length === 1 ? 'submission' : 'submissions'}`;
    submissions.forEach((item) => {
      const row = document.createElement('tr');
      [item.name, item.phone, `${item.score} / ${item.total}`, new Date(item.submitted_at).toLocaleString()]
        .forEach((value) => {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.append(cell);
        });
      list.append(row);
    });
  }

  $('admin-login-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!supabaseClient) return;

    const button = $('admin-login-btn');
    const status = $('admin-status');
    button.disabled = true;
    status.className = 'status';
    status.textContent = 'Signing in…';
    try {
      const { error } = await supabaseClient.auth.signInWithPassword({
        email: $('admin-email').value.trim(),
        password: $('admin-password').value,
      });
      if (error) {
        status.classList.add('error');
        status.textContent = `Sign-in failed: ${error.message}`;
        return;
      }
      $('admin-password').value = '';
      await renderDashboard();
    } catch (err) {
      status.classList.add('error');
      status.textContent = `Sign-in failed: ${err.message}`;
    } finally {
      button.disabled = false;
    }
  });

  $('admin-signout-btn').addEventListener('click', async () => {
    const status = $('admin-status');
    try {
      const { error } = await supabaseClient.auth.signOut();
      if (error) {
        status.className = 'status error';
        status.textContent = `Could not sign out: ${error.message}`;
        return;
      }
      await renderDashboard();
    } catch (err) {
      status.className = 'status error';
      status.textContent = `Could not sign out: ${err.message}`;
    }
  });

  $('admin-refresh-btn').addEventListener('click', renderDashboard);
  renderDashboard();
})();
