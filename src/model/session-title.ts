/** What a session with no title is called, wherever its title is shown. */
const UNTITLED = "Untitled session"

export const titleOf = (title: string | null | undefined) => title || UNTITLED
