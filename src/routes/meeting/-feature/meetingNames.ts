const adjectives = [
  'Amber', 'Bold', 'Brave', 'Breezy', 'Bright', 'Brisk', 'Calm', 'Cheerful',
  'Clever', 'Cozy', 'Crisp', 'Curious', 'Daring', 'Dusky', 'Eager', 'Gentle',
  'Golden', 'Happy', 'Jolly', 'Lively', 'Lucky', 'Lunar', 'Mellow', 'Merry',
  'Misty', 'Nimble', 'Quiet', 'Rosy', 'Silver', 'Sunny', 'Swift', 'Velvet',
]

const nouns = [
  'Acorn', 'Badger', 'Beacon', 'Birch', 'Brook', 'Cedar', 'Comet', 'Coral',
  'Dolphin', 'Falcon', 'Fern', 'Finch', 'Fox', 'Heron', 'Island', 'Kite',
  'Lantern', 'Maple', 'Meadow', 'Moon', 'Otter', 'Owl', 'Pebble', 'Pine',
  'Puffin', 'Robin', 'Seal', 'Sparrow', 'Star', 'Tiger', 'Turtle', 'Willow',
]

export function suggestMeetingName(currentName: string) {
  const adjective = adjectives[Math.floor(Math.random() * adjectives.length)]
  const noun = nouns[Math.floor(Math.random() * nouns.length)]
  const number = 100 + Math.floor(Math.random() * 900)
  const suggestion = `${adjective}-${noun}-${number}`
  if (suggestion === currentName) {
    return `${adjective}-${noun}-${number === 999 ? 100 : number + 1}`
  }
  return suggestion
}
