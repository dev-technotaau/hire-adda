/**
 * Tests for reading Meta's template analytics (utils/wa-template-analytics):
 * how clicks are counted, and how a template's Marketing Messages API figures
 * join its Cloud API ones.
 *
 * Both fail quietly. Counting Meta's unique-clicker entries as clicks doubled
 * every link click on two dashboards, and reading one endpoint only made a
 * marketing template routed through the other look as if it had not been sent.
 */
import {
  mergeMarketingMessagesRows,
  templateClickCount,
  type TemplateAnalyticsRow,
} from '../wa-template-analytics';

describe('templateClickCount', () => {
  it('counts clicks, not clicks plus the people who clicked', () => {
    // What Meta reports for one URL button clicked 10 times by 8 people, and a
    // quick reply tapped 3 times
    const clicked = [
      { type: 'url_button', button_content: 'Shop now', count: 10 },
      { type: 'unique_url_button', button_content: 'Shop now', count: 8 },
      { type: 'quick_reply_button', button_content: 'Stop', count: 3 },
    ];

    expect(templateClickCount(clicked)).toBe(13);
  });

  it('reads a plain number, and nothing as zero', () => {
    expect(templateClickCount(7)).toBe(7);
    expect(templateClickCount('4')).toBe(4);
    expect(templateClickCount(undefined)).toBe(0);
    expect(templateClickCount([{ type: 'url_button', count: 'x' }])).toBe(0);
  });
});

describe('mergeMarketingMessagesRows', () => {
  const row = (id: string, sent: number, clicked = 0): TemplateAnalyticsRow => ({
    templateId: id,
    name: `tpl_${id}`,
    sent,
    delivered: sent,
    read: Math.floor(sent / 2),
    clicked,
    marketingMessagesSent: 0,
  });

  it("adds a template's Marketing Messages API sends to its Cloud API ones", () => {
    const merged = mergeMarketingMessagesRows([row('a', 10, 1)], [row('a', 90, 9)]);

    expect(merged).toEqual([
      {
        templateId: 'a',
        name: 'tpl_a',
        sent: 100,
        delivered: 100,
        read: 50,
        clicked: 10,
        marketingMessagesSent: 90,
      },
    ]);
  });

  it('keeps a template sent through one endpoint only, busiest first', () => {
    const merged = mergeMarketingMessagesRows([row('a', 5)], [row('b', 40)]);

    expect(merged.map((r) => [r.templateId, r.sent, r.marketingMessagesSent])).toEqual([
      ['b', 40, 40],
      ['a', 5, 0],
    ]);
  });

  it('leaves the rows it was given untouched', () => {
    const cloud = [row('a', 10)];
    mergeMarketingMessagesRows(cloud, [row('a', 5)]);

    expect(cloud[0].sent).toBe(10);
  });
});
