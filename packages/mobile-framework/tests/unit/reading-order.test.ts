// Unit tests for the reading order: what a screen reader says on a screen, in order.
import { describe, expect, it } from 'vitest';
import { readingOrder } from '../../src/a11y';

const tree = (body: string) =>
  `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy index="0" rotation="0">${body}</hierarchy>`;
const node = (attrs: string, children = '') =>
  `<android.view.View ${attrs} displayed="true">${children}</android.view.View>`;

describe('what a screen reader says, in order', () => {
  it('reads headings and controls top to bottom; a control is one stop, with the text inside it', () => {
    const xml = tree(
      node('class="android.widget.TextView" text="Sign in" clickable="false" bounds="[0,0][1080,100]"') +
        node(
          'class="android.widget.EditText" content-desc="input-email" clickable="true" bounds="[0,120][1080,240]"',
        ) +
        node(
          'class="android.view.ViewGroup" clickable="true" bounds="[0,300][1080,420]"',
          node('class="android.widget.TextView" text="LOGIN" clickable="false" bounds="[400,320][680,400]"') +
            node('class="android.widget.TextView" text="now" clickable="false" bounds="[700,320][800,400]"'),
        ),
    );
    expect(readingOrder(xml)).toEqual(['Sign in', 'input-email', 'LOGIN, now']);
  });

  it('names a control with nothing to say, and leaves out what is off screen and the system bars', () => {
    const xml = tree(
      node('class="android.widget.ImageButton" clickable="true" bounds="[0,0][90,90]"') +
        node('class="android.widget.TextView" text="hidden" clickable="false" bounds="[0,0][0,0]"') +
        node(
          'class="android.view.View" resource-id="com.android.systemui:id/clock" text="12:00" clickable="false" bounds="[0,0][100,40]"',
        ),
    );
    expect(readingOrder(xml)).toEqual(['(unlabelled ImageButton)']);
  });
});
