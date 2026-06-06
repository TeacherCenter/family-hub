import { escapeHtml } from '../utils/constants.js';

export function renderSetup(setupState = {}) {
  const familyName = escapeHtml(setupState.familyName || 'The Harper Family');
  const familyId = escapeHtml(setupState.familyId || 'harper-home');

  return `
    <div class="page setup-page">
      <div class="setup-shell">
        <div class="setup-hero">
          <p class="setup-eyebrow">Family Hub</p>
          <h1>Set up the home screen for your family</h1>
          <p class="setup-copy">
            Choose a household name and a shared family code. This is the first screen your family sees,
            and it is designed for adults to complete once before handing the tablet to the kids.
          </p>
        </div>

        <form class="setup-card" id="setup-form">
          <label class="setup-field">
            <span>Household name</span>
            <input name="familyName" value="${familyName}" placeholder="The Harper Family" maxlength="40" required />
          </label>

          <label class="setup-field">
            <span>Family code</span>
            <input name="familyId" value="${familyId}" placeholder="harper-home" maxlength="32" required />
            <small>Keep this code private. Everyone in the household uses the same one.</small>
          </label>

          <button class="setup-button" type="submit">Finish setup</button>

          <p class="setup-note">
            After setup, the app opens directly to the dashboard and keeps the code hidden from kids by default.
          </p>
        </form>
      </div>
    </div>`;
}
