import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ProjectTeamSummary, type ProjectTeamField } from './ProjectTeamSummary';

const ALL: ProjectTeamField[] = ['salesStaff', 'engineers', 'fabricationLead', 'fabricationAssistants', 'installationCrew'];

const render = (props: Parameters<typeof ProjectTeamSummary>[0]) => renderToStaticMarkup(<ProjectTeamSummary {...props} />);

describe('ProjectTeamSummary (Details Team strip)', () => {
  it('staff: shows the whole team with names', () => {
    const html = render({
      fields: ALL,
      salesStaff: 'Kendl Johnson',
      engineers: [{ name: 'Elon Musk', phone: '09171234567' }],
      fabricationLead: 'Fab Lead',
      fabricationAssistants: ['Ana Assist', 'Ben Assist'],
      installationCrew: ['Crew One'],
      showPhones: true,
    });
    for (const text of ['Sales Staff', 'Kendl Johnson', 'Engineer', 'Elon Musk', 'Fabrication Lead', 'Fab Lead', 'Assistants', 'Ana Assist, Ben Assist', 'Installation Crew', 'Crew One']) {
      expect(html).toContain(text);
    }
    expect(html).toContain('href="tel:09171234567"');
  });

  it('says Not assigned for empty fields (the For Ocular stage)', () => {
    const html = render({ fields: ALL, salesStaff: 'Kendl Johnson', installationCrew: [] });
    expect(html.match(/Not assigned/g)).toHaveLength(4);
    expect(html).toContain('Installation Crew');
  });

  it('labels several engineers as Engineers', () => {
    const html = render({ fields: ['engineers'], engineers: [{ name: 'A One' }, { name: 'B Two' }] });
    expect(html).toContain('>Engineers<');
    expect(html).toContain('A One');
    expect(html).toContain('B Two');
  });

  it('customer Details: only the Sales Staff name, no phones', () => {
    const html = render({
      fields: ['salesStaff'],
      salesStaff: 'Kendl Johnson',
      engineers: [{ name: 'Elon Musk', phone: '0917' }],
      fabricationLead: 'Fab Lead',
    });
    expect(html).toContain('Kendl Johnson');
    for (const hidden of ['Engineer', 'Elon Musk', 'Fabrication Lead', 'Assistants', 'Installation Crew', 'tel:']) {
      expect(html).not.toContain(hidden);
    }
  });

  it('customer Fabrication tab: lead, assistants and crew, no sales staff', () => {
    const html = render({
      title: 'Fabrication Team',
      fields: ['fabricationLead', 'fabricationAssistants', 'installationCrew'],
      salesStaff: 'Kendl Johnson',
      fabricationLead: 'Fab Lead',
      fabricationAssistants: ['Ana Assist'],
      installationCrew: ['Crew One'],
    });
    expect(html).toContain('Fabrication Team');
    expect(html).toContain('Fab Lead');
    expect(html).toContain('Ana Assist');
    expect(html).toContain('Crew One');
    expect(html).not.toContain('Kendl Johnson');
    expect(html).not.toContain('Sales Staff');
  });

  it('leaves out the crew for a job that is not on-site', () => {
    const html = render({ fields: ['fabricationLead', 'fabricationAssistants', 'installationCrew'], installationCrew: null });
    expect(html).not.toContain('Installation Crew');
    expect(html).toContain('Fabrication Lead');
  });

  it('hides phone links when showPhones is off', () => {
    const html = render({ fields: ['engineers'], engineers: [{ name: 'Elon Musk', phone: '0917' }] });
    expect(html).toContain('Elon Musk');
    expect(html).not.toContain('tel:');
  });

  it('is names only: never renders a button or select', () => {
    const html = render({ fields: ALL, salesStaff: 'Kendl Johnson', installationCrew: [] });
    expect(html).not.toMatch(/<button|<select|role="combobox"/);
  });
});
