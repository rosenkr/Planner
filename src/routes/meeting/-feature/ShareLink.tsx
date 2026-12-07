import { useEffect, useRef, useState } from 'react'
import copyIcon from './copy-animation-click.svg?raw'
import { formatInviteUrl } from './meeting'

export function ShareLink({ code }: { code: string }) {
  const path = '/invite/' + code
  const [origin, setOrigin] = useState('')
  const [notice, setNotice] = useState('')
  const iconRef = useRef<HTMLSpanElement>(null)
  const linkRef = useRef<HTMLAnchorElement>(null)
  useEffect(() => { setOrigin(window.location.origin) }, [])
  const href = origin ? formatInviteUrl(code, origin) : path

  async function copyLink() {
    const link = linkRef.current
    if (!link) return

    try {
      await navigator.clipboard.writeText(link.href)
    } catch {
      window.getSelection()?.selectAllChildren(link)
      setNotice('Copy the link address manually.')
      return
    }

    setNotice('Link copied.')
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    iconRef.current?.querySelectorAll<SVGAnimationElement>('animate, animateTransform')
      .forEach(animation => animation.beginElement())
  }

  return (
    <div className="meeting-share">
      <a ref={linkRef} href={href}>{href}</a>
      <button className="meeting-copy-link" type="button" aria-label="Copy link" title="Copy link" onClick={copyLink}>
        <span ref={iconRef} aria-hidden="true" dangerouslySetInnerHTML={{ __html: copyIcon }} />
      </button>
      <span role="status">{notice}</span>
    </div>
  )
}
