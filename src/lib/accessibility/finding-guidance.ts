import type { AccessibilityFinding, AccessibilityNode } from "../../types/accessibility";

export type ElementEvidence = {
  tagName: string | null;
  attributes: Array<{ name: string; value: string; hasValue: boolean }>;
  visibleText: string;
  availableName: string | null;
};

export type FindingGuidance = {
  title: string;
  explanation: string;
  whyItMatters: string;
  whoMayBeAffected: string;
  recommendation: string;
  example?: string;
  exampleNote?: string;
};

function decodeCommonEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&amp;/gi, "&");
}

export function getElementEvidence(html: string): ElementEvidence {
  const openingTag = /^\s*<([a-z][a-z0-9:-]*)\b((?:[^>"']|"[^"]*"|'[^']*')*)>/i.exec(html);
  if (!openingTag) {
    return { tagName: null, attributes: [], visibleText: "", availableName: null };
  }

  const attributes: ElementEvidence["attributes"] = [];
  const attributePattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let attributeMatch: RegExpExecArray | null;
  while ((attributeMatch = attributePattern.exec(openingTag[2]))) {
    const name = attributeMatch[1].toLowerCase();
    if (name === "/") continue;
    const hasValue = attributeMatch[2] !== undefined ||
      attributeMatch[3] !== undefined ||
      attributeMatch[4] !== undefined;
    const value = decodeCommonEntities(attributeMatch[2] ?? attributeMatch[3] ?? attributeMatch[4] ?? "");
    attributes.push({ name, value, hasValue });
  }

  const attribute = (name: string) => attributes.find((item) => item.name === name)?.value.trim();
  const innerMarkup = html.slice(openingTag[0].length)
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, " ")
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]*>/g, " ");
  const visibleText = decodeCommonEntities(innerMarkup).replace(/\s+/g, " ").trim();
  const tagName = openingTag[1].toLowerCase();
  const inputType = attribute("type")?.toLowerCase();
  const hasAriaLabel = attributes.some((item) => item.name === "aria-label");
  const hasAlt = attributes.some((item) => item.name === "alt");
  const labelledBy = attribute("aria-labelledby");
  const altText = tagName === "img" || (tagName === "input" && inputType === "image")
    ? attribute("alt")
    : undefined;
  const availableName = hasAriaLabel
    ? attribute("aria-label") || "The aria-label attribute is empty."
    : labelledBy
      ? `Referenced text is not available in this snippet (aria-labelledby="${labelledBy}").`
      : hasAlt && (tagName === "img" || (tagName === "input" && inputType === "image"))
        ? altText || "The alt attribute is empty."
        : visibleText || attribute("title") || null;

  return { tagName, attributes, visibleText, availableName };
}

function nodeEvidence(node: AccessibilityNode): ElementEvidence {
  return getElementEvidence(node.html);
}

function ariaAllowedAttributeGuidance(finding: AccessibilityFinding): FindingGuidance | null {
  if (finding.ruleId !== "aria-allowed-attr" || !finding.nodes.length) return null;
  const evidence = finding.nodes.map(nodeEvidence);
  const isLinkWithSelectedState = evidence.every((item) => {
    const role = item.attributes.find((attribute) => attribute.name === "role")?.value.toLowerCase();
    const selected = item.attributes.some((attribute) => attribute.name === "aria-selected");
    const hasHref = item.attributes.some((attribute) => attribute.name === "href" && attribute.value.length > 0);
    return item.tagName === "a" && selected && (role === "link" || (!role && hasHref));
  });

  if (!isLinkWithSelectedState) return null;
  return {
    title: "A link uses a selection state that links do not normally support",
    explanation: "The saved HTML shows a normal link with aria-selected. A link navigates to another location; it is not usually a selectable item in a widget.",
    whyItMatters: "Assistive technology may ignore or misreport this state, so visitors may not know which page or item is current.",
    whoMayBeAffected: "People using screen readers or other assistive technology that announces element roles and states.",
    recommendation: "Remove aria-selected from a normal link. If the link represents the current page, use aria-current=\"page\" instead. If it is actually part of a selectable widget, first verify that the widget's semantic role and keyboard behavior are correct.",
    example: '<a href="/topics" aria-current="page">Topics</a>',
    exampleNote: "Illustrative only: use aria-current=\"page\" only when this link points to the current page.",
  };
}

const ruleGuidance: Record<string, FindingGuidance> = {
  "image-alt": {
    title: "An image needs an appropriate text alternative",
    explanation: "The image does not have text that communicates its purpose, or its alternative text may not be suitable.",
    whyItMatters: "Without an equivalent text alternative, information conveyed by an image can be missed.",
    whoMayBeAffected: "People who are blind or have low vision and use screen readers or other text-based access tools.",
    recommendation: "Add concise alternative text that communicates the image's purpose. If the image is purely decorative and adds no information, use an empty alt attribute instead.",
    example: '<img src="chart.png" alt="Monthly visits increased from January to June">',
    exampleNote: "Placeholder wording: describe what the real image communicates; do not copy this text unless it is accurate.",
  },
  "button-name": {
    title: "A button needs a clear name",
    explanation: "The button may not expose a text label that explains what it does.",
    whyItMatters: "Visitors need to understand a button's purpose before activating it, including when controls are announced outside their visual context.",
    whoMayBeAffected: "People using screen readers, voice control, or other assistive technology.",
    recommendation: "Give the button visible text that describes its action. If an icon-only button is necessary, provide a concise accessible name such as aria-label.",
    example: '<button type="button" aria-label="Close dialog">x</button>',
    exampleNote: "The label must describe the actual action; prefer visible text when it fits the design.",
  },
  "link-name": {
    title: "A link needs a clear name",
    explanation: "The link may not have text that tells visitors where it goes or what it opens.",
    whyItMatters: "A link with no meaningful name is difficult to identify when navigating through links or using assistive technology.",
    whoMayBeAffected: "People using screen readers, voice control, or keyboard navigation.",
    recommendation: "Add concise link text that describes the destination. For an image-only link, provide an alternative name that explains the destination.",
    example: '<a href="/pricing">View pricing</a>',
  },
  "color-contrast": {
    title: "Text may be difficult to distinguish from its background",
    explanation: "Axe-core found a text and background color combination that may not provide enough contrast.",
    whyItMatters: "Low contrast can make text harder to read, especially in small text or challenging lighting conditions.",
    whoMayBeAffected: "People with low vision, color-vision differences, or anyone reading in bright or dim environments.",
    recommendation: "Check the actual foreground and background colors, including hover and focus states, and adjust them to meet the applicable contrast requirement. Review the axe-core guidance for the exact text and context.",
  },
  label: {
    title: "A form control needs a clear label",
    explanation: "A form field may not have a programmatically associated label that identifies what information it expects.",
    whyItMatters: "Without a label, visitors may not know what to enter, and assistive technology may announce the control without useful context.",
    whoMayBeAffected: "People using screen readers, voice input, or cognitive support tools.",
    recommendation: "Add a visible label and associate it with the control using matching for/id values, or use the appropriate native label relationship.",
    example: '<label for="email">Email address</label><input id="email" name="email">',
  },
  "select-name": {
    title: "A selection control needs a clear label",
    explanation: "The select control may not identify what choice the visitor is being asked to make.",
    whyItMatters: "Visitors need context to understand the available choices and the effect of their selection.",
    whoMayBeAffected: "People using screen readers, keyboard navigation, or voice input.",
    recommendation: "Provide a visible label associated with the select control, and ensure its options make sense in that context.",
    example: '<label for="region">Choose a region</label><select id="region">...</select>',
  },
  "document-title": {
    title: "The page needs a useful title",
    explanation: "The page title is missing or does not provide a useful description of the page.",
    whyItMatters: "A clear title helps visitors identify the page in browser tabs, history, and assistive technology.",
    whoMayBeAffected: "People using screen readers and visitors with multiple tabs or pages open.",
    recommendation: "Set a concise, page-specific document title that describes the page's main purpose.",
    example: "<title>Account settings | Example site</title>",
  },
  "html-has-lang": {
    title: "The page needs its primary language identified",
    explanation: "The document does not identify the language used for its main content.",
    whyItMatters: "Assistive technology uses the language setting to choose pronunciation and language-specific behavior.",
    whoMayBeAffected: "People using screen readers, text-to-speech, or translation tools.",
    recommendation: "Set the correct language code on the root html element. Use the language of the page's primary content.",
    example: '<html lang="en">',
  },
  "frame-title": {
    title: "An embedded frame needs a descriptive title",
    explanation: "The frame may not tell visitors what content it contains.",
    whyItMatters: "Visitors navigating between page regions need to identify the purpose of each embedded frame.",
    whoMayBeAffected: "People using screen readers or keyboard navigation.",
    recommendation: "Add a concise title attribute to the frame that describes its content or purpose.",
    example: '<iframe title="Store location map" src="..."></iframe>',
  },
  "heading-order": {
    title: "The heading structure may skip levels",
    explanation: "A heading's level may not follow the surrounding heading structure.",
    whyItMatters: "Headings provide an outline that visitors use to understand and navigate the page.",
    whoMayBeAffected: "People who navigate by headings, including screen reader users.",
    recommendation: "Choose heading levels based on the content hierarchy, not visual size. Use CSS for appearance rather than skipping heading levels for styling.",
  },
  "empty-heading": {
    title: "A heading has no text",
    explanation: "The heading element appears to be empty or has no usable text in the saved markup.",
    whyItMatters: "An empty heading creates a confusing stop in the page outline without telling visitors what the section contains.",
    whoMayBeAffected: "People navigating by headings, including screen reader users.",
    recommendation: "Add a concise heading that describes the section, or remove the heading element if it is not needed.",
  },
  "duplicate-id": {
    title: "An identifier is used more than once",
    explanation: "More than one element may use the same id value on this page.",
    whyItMatters: "Repeated IDs can cause labels, links, or scripts to point to the wrong element.",
    whoMayBeAffected: "People using assistive technology, and visitors relying on in-page links or form labels.",
    recommendation: "Give every id a unique value within the page, then update any labels or references that point to it.",
  },
  "aria-required-attr": {
    title: "An ARIA role is missing a required state or property",
    explanation: "The role in the saved markup requires an additional ARIA attribute.",
    whyItMatters: "Without required role information, assistive technology may not understand the element's current state or purpose.",
    whoMayBeAffected: "People using screen readers or other assistive technology.",
    recommendation: "Confirm the element's intended role and provide the required attributes with values that reflect its actual state. Prefer native HTML when it provides the needed behavior.",
  },
  "aria-valid-attr-value": {
    title: "An ARIA attribute has a value the role may not accept",
    explanation: "A saved ARIA attribute value may be invalid or outside the values supported for that attribute.",
    whyItMatters: "Assistive technology may ignore the value or announce an incorrect state.",
    whoMayBeAffected: "People using screen readers or other assistive technology.",
    recommendation: "Check the attribute's allowed values and the element's semantic role. Use a value that describes the real state; do not change it to a guessed value.",
  },
  region: {
    title: "Some content may not be inside a named page region",
    explanation: "Axe-core found content that may sit outside a landmark such as main, navigation, or complementary.",
    whyItMatters: "Named regions help visitors move directly to important areas instead of navigating every element in sequence.",
    whoMayBeAffected: "People using screen readers or keyboard shortcuts to navigate by page regions.",
    recommendation: "Place meaningful content inside appropriate landmark elements. Do not wrap content in a landmark solely to silence a check; choose landmarks that match the page structure.",
  },
  "landmark-one-main": {
    title: "The page needs one main content region",
    explanation: "Axe-core did not find exactly one main landmark for the page's primary content.",
    whyItMatters: "A main region gives visitors a direct way to skip repeated navigation and reach the page's central content.",
    whoMayBeAffected: "People using screen readers or keyboard navigation.",
    recommendation: "Use one main element or main landmark for the page's primary content. Do not add a second main region to nested or repeated content.",
  },
};

const fallbackGuidance: FindingGuidance = {
  title: "An accessibility check flagged this element",
  explanation: "Axe-core identified an element that did not satisfy this automated check. The scan does not contain enough context to safely infer a specific code change.",
  whyItMatters: "Depending on the element and rule, visitors may have difficulty understanding, navigating, or operating part of the page.",
  whoMayBeAffected: "The people affected depend on the element and issue; this can include visitors using assistive technology or alternative ways to navigate.",
  recommendation: "Review the element's purpose, semantic HTML, and the axe-core rule guidance. The saved context may not be enough to choose a safe code change, so confirm the intended behavior before changing its role, attributes, or content.",
};

export function getFindingGuidance(finding: AccessibilityFinding): FindingGuidance {
  return ariaAllowedAttributeGuidance(finding) ?? ruleGuidance[finding.ruleId] ?? fallbackGuidance;
}
