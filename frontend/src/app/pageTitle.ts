const APP_NAME = 'Helpdesk'

// What a route may carry in its handle. Only the title is read here.
export interface RouteHandle {
  title?: string
}

function titleOf(handle: unknown): string | undefined {
  if (typeof handle !== 'object' || handle === null || !('title' in handle)) {
    return undefined
  }
  return typeof handle.title === 'string' ? handle.title : undefined
}

// The deepest route with a title names the page, before the app's name, so open tabs can be told apart.
export function pageTitle(matches: ReadonlyArray<{ handle: unknown }>): string {
  const title = matches.map((match) => titleOf(match.handle)).findLast((each) => each !== undefined)
  return title === undefined ? APP_NAME : `${title} - ${APP_NAME}`
}
