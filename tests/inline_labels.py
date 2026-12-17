"""Read the rendered labels in offline browser regression fixtures."""
LABEL = """node => node?.matches('[data-cgw-inline-label]')
  ? node.dataset.cgwInlineLabel
  : node ? [...node.querySelectorAll('[data-cgw-inline-label]')].map(n=>n.dataset.cgwInlineLabel).join('') : undefined"""

def install(page):
    page.evaluate("window.__inlineLabel = " + LABEL)

def label(locator):
    return locator.evaluate(LABEL)

def labels(locator):
    return locator.evaluate_all("nodes => nodes.map(" + LABEL + ")")
