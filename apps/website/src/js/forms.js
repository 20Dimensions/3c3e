// Only the explicit link click sends the draft to GitHub. Never include contact fields.
function issueDraft(kind, data) {
  const value = (key) => String(data.get(key) || '').trim();
  if (kind === 'faq') {
    const question = value('question');
    const summary = Array.from(question.replace(/\s+/g, ' ')).slice(0, 72).join('');
    return { title: `[FAQ] ${summary}`, body: question };
  }
  if (kind === 'showcase') {
    return {
      title: `[Showcase] ${value('site_name')}`,
      body: [
        value('site_url'),
        data.getAll('packages').join(', '),
        value('description'),
      ].filter(Boolean).join('\n\n'),
    };
  }
  return { title: `[Package] ${value('title')}`, body: value('body') };
}

export function initForms() {
  const request = document.querySelector('[data-license-request]');
  if (request) initProjectRequest(request);

  for (const form of document.querySelectorAll('[data-issue-form]')) {
    const status = form.querySelector('[role="status"]');
    const button = form.querySelector('button[type="submit"]');
    form.addEventListener('input', (event) => {
      event.target.setCustomValidity('');
      status.replaceChildren();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      for (const field of form.querySelectorAll('[required]')) {
        if (!field.value.trim()) {
          field.setCustomValidity(status.dataset.required);
          field.reportValidity();
          return;
        }
      }

      const draft = issueDraft(form.dataset.issueForm, new FormData(form));
      const link = document.createElement('a');
      link.href = `${form.dataset.repoUrl}/issues/new?${new URLSearchParams(draft)}`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = status.dataset.open;
      status.replaceChildren(status.dataset.ready + ' ', link);
      link.focus();
    });
    button.disabled = false;
  }
}

// Keep project details out of GitHub drafts and form submissions.
function initProjectRequest(form) {
  const project = form.querySelector('textarea');
  const status = form.querySelector('[role="status"]');
  project.addEventListener('input', () => {
    project.setCustomValidity('');
    status.replaceChildren();
  });
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const body = project.value.trim();
    if (!body) {
      project.setCustomValidity(status.dataset.required);
      project.reportValidity();
      return;
    }

    const link = document.createElement('a');
    const subject = encodeURIComponent(form.dataset.subject);
    link.href = `mailto:${form.dataset.email}?subject=${subject}&body=${encodeURIComponent(body)}`;
    link.textContent = status.dataset.open;
    status.replaceChildren(status.dataset.ready + ' ', link);
    link.focus();
  });
  form.hidden = false;
}
