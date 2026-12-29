import {
  appDetailsClasses,
  appDetailsHeaderClasses,
  Focusable,
  Navigation,
  showModal
} from '@decky/ui'
import React, {
  ReactElement,
  FC,
  CSSProperties,
  ReactNode,
  useState,
  useRef,
  useLayoutEffect
} from 'react'
import { FaReact, FaPaperPlane, FaChartBar } from 'react-icons/fa'
import { IoLogoTux } from 'react-icons/io'
import AnalysisModal from './AnalysisModal'
import AnalysisErrorBoundary from './AnalysisErrorBoundary'

import useAppId from '../../hooks/useAppId'
import useBadgeData from '../../hooks/useBadgeData'
import useTranslations from '../../hooks/useTranslations'
import useProtonDBAuth from '../../hooks/useProtonDBAuth'

import { Button, ButtonProps } from '../button'

import style from './style'
import { useSettings } from '../../hooks/useSettings'
import { isValidAnalysis } from './analysisGuard'

type ExtendedButtonProps = ButtonProps & {
  children: ReactNode
  type: 'button'
  style?: CSSProperties
  className: string
}

const DeckButton = Button as FC<ExtendedButtonProps>

const TOP_POSITIONS = {
  tl: { top: '40px', left: '20px' },
  tr: { top: '60px', right: '20px' },
  tm: { top: '60px', left: '50%', transform: 'translateX(-50%)' }
}

// top of the badge to the bottom of the hero image: 40px regular badge + 10px free space
const BOTTOM_OFFSET = 50
// after this we show the badge anyway, on the fallback position
const HERO_WAIT_MS = 1000

function getPositionStyle(
  position: string,
  heroHeight: number | null
): CSSProperties {
  if (position in TOP_POSITIONS) {
    return TOP_POSITIONS[position as keyof typeof TOP_POSITIONS]
  }

  // For bottom positions, calculate based on hero height
  const topValue = heroHeight ? `${heroHeight - BOTTOM_OFFSET}px` : '290px' // fallback if height unknown

  switch (position) {
    case 'bl':
      return { top: topValue, left: '20px' }
    case 'br':
      return { top: topValue, right: '20px' }
    case 'bm':
      return { top: topValue, left: '50%', transform: 'translateX(-50%)' }
    default:
      return TOP_POSITIONS.tl
  }
}

function findTopCapsuleParent(ref: HTMLDivElement | null): Element | null {
  // A Steam update can remove these, an error here is breaking the game page
  if (!appDetailsClasses?.Header || !appDetailsHeaderClasses?.TopCapsule) {
    return null
  }

  const children = ref?.parentElement?.children
  if (!children) {
    return null
  }

  let headerContainer: Element | undefined
  for (const child of children) {
    // className is not a string on a svg
    if (child.getAttribute('class')?.includes(appDetailsClasses.Header)) {
      headerContainer = child
      break
    }
  }

  if (!headerContainer) {
    return null
  }

  let topCapsule: Element | null = null
  for (const child of headerContainer.children) {
    if (
      child.getAttribute('class')?.includes(appDetailsHeaderClasses.TopCapsule)
    ) {
      topCapsule = child
      break
    }
  }

  return topCapsule
}

interface ProtonMedalProps {
  hideSubmit?: boolean
  context?: 'library' | 'store'
  appId?: string
}

export default function ProtonMedal({
  hideSubmit = false,
  context = 'library',
  appId: propAppId
}: ProtonMedalProps): ReactElement {
  const t = useTranslations()
  const detectedAppId = useAppId()
  const appId = propAppId || detectedAppId
  const { protonDBTier, linuxSupport, analysis, refresh } = useBadgeData(appId)
  const { settings, loading } = useSettings()
  const {
    isLoggedIn,
    isLoading: authLoading,
    recheckLoginStatus
  } = useProtonDBAuth()

  // There will be no mutation when the page is loaded (either from exiting the game
  // or just newly opening the page), therefore it's visible by default.
  const [show, setShow] = useState<boolean>(true)
  const [heroHeight, setHeroHeight] = useState<number | null>(null)
  const [heroWaitOver, setHeroWaitOver] = useState<boolean>(false)
  const ref = useRef<HTMLDivElement | null>(null)

  // Combined effect for mutation observer and height measurement
  // Layout effect, so with the header already there we measure before the first paint
  useLayoutEffect(() => {
    // Only observe mutations for library context
    if (context !== 'library' || !appId || !settings.enableLibraryBadge) {
      return
    }
    // The previous game could have been left in fullscreen
    setShow(true)
    setHeroHeight(null)
    setHeroWaitOver(false)

    let mutationObserver: MutationObserver | null = null
    let resizeObserver: ResizeObserver | null = null
    let retryTimeout: ReturnType<typeof setTimeout> | null = null

    const setupObservers = () => {
      const topCapsule = findTopCapsuleParent(ref?.current)
      if (!topCapsule) {
        // Retry after a short delay - the DOM might not be fully ready
        retryTimeout = setTimeout(setupObservers, 100)
        return
      }

      // Set up mutation observer for fullscreen detection
      mutationObserver = new MutationObserver((entries) => {
        for (const entry of entries) {
          if (entry.type !== 'attributes' || entry.attributeName !== 'class') {
            continue
          }

          const className = (entry.target as Element).className
          const fullscreenMode =
            className.includes(appDetailsHeaderClasses.FullscreenEnterStart) ||
            className.includes(appDetailsHeaderClasses.FullscreenEnterActive) ||
            className.includes(appDetailsHeaderClasses.FullscreenEnterDone) ||
            className.includes(appDetailsHeaderClasses.FullscreenExitStart) ||
            className.includes(appDetailsHeaderClasses.FullscreenExitActive)
          const fullscreenAborted = className.includes(
            appDetailsHeaderClasses.FullscreenExitDone
          )

          setShow(!fullscreenMode || fullscreenAborted)
        }
      })
      mutationObserver.observe(topCapsule, {
        attributes: true,
        attributeFilter: ['class']
      })

      // Set up height measurement
      const updateHeight = () => {
        // offsetHeight is not changing when Steam scales the page in an animation
        const height = (topCapsule as HTMLElement).offsetHeight
        if (height > 0) setHeroHeight(height)
      }
      updateHeight()

      // Observe for resize changes
      resizeObserver = new ResizeObserver(updateHeight)
      resizeObserver.observe(topCapsule)
    }

    setupObservers()
    const heroWaitTimeout = setTimeout(
      () => setHeroWaitOver(true),
      HERO_WAIT_MS
    )

    return () => {
      clearTimeout(heroWaitTimeout)
      if (retryTimeout) clearTimeout(retryTimeout)
      if (mutationObserver) mutationObserver.disconnect()
      if (resizeObserver) resizeObserver.disconnect()
    }
  }, [context, appId, settings.enableLibraryBadge])

  // Don't render for non-Steam games (no valid appId means it's not a Steam game)
  if (!appId) {
    return <></>
  }

  // Don't render library badge if disabled in settings
  if (context === 'library' && !settings.enableLibraryBadge) {
    return <></>
  }

  const tierClass =
    `protondb-decky-indicator-${protonDBTier || 'silver'}` as const
  const nativeClass = linuxSupport ? 'protondb-decky-indicator-native' : ''
  const sizeClass = `protondb-decky-indicator-${
    settings.size || 'regular'
  }` as const

  const labelTypeOnHoverClass =
    settings.size !== 'minimalist' || settings.labelTypeOnHover === 'off'
      ? ''
      : `protondb-decky-indicator-label-on-hover-${settings.labelTypeOnHover}`

  // Conditional styling based on context
  const containerStyle =
    context === 'store'
      ? {
          position: 'relative' as const,
          marginTop: '16px',
          marginBottom: '16px',
          display: 'flex',
          justifyContent: 'flex-start'
        }
      : {
          position: 'absolute' as const,
          // Above the hero artwork, that comes later in the DOM
          zIndex: 1000,
          ...getPositionStyle(settings.position, heroHeight)
        }

  // Bottom positions need the hero height, else the badge is jumping
  const waitForHero =
    context === 'library' &&
    !(settings.position in TOP_POSITIONS) &&
    heroHeight === null &&
    !heroWaitOver

  const roundedClass = settings.roundedCorners ? 'protondb-decky-rounded' : ''

  const containerClassName =
    context === 'store'
      ? `protondb-decky-indicator-container protondb-store-context ${roundedClass}`
      : `protondb-decky-indicator-container ${roundedClass}`

  const compact = context === 'library' && settings.size === 'minimalist'

  const trendBorderColors: Record<string, string> = {
    improving: '#4ade80',
    declining: '#f87171'
  }
  const trendDirection = analysis?.trend?.direction
  const trendBorderStyle: CSSProperties =
    trendDirection && trendBorderColors[trendDirection]
      ? {
          border: `2px solid ${trendBorderColors[trendDirection]}`,
          boxShadow: `0 0 6px ${trendBorderColors[trendDirection]}55`
        }
      : {}

  return (
    <div ref={ref} className={containerClassName} style={containerStyle}>
      {show && !loading && !waitForHero && (
        <>
          {style}
          <Focusable
            style={{ display: 'flex', gap: '8px' }}
            flow-children="row"
          >
            <div
              style={{
                borderRadius: settings.roundedCorners ? '8px' : '0',
                ...trendBorderStyle
              }}
            >
              <DeckButton
                className={`protondb-decky-indicator ${tierClass} ${nativeClass} ${sizeClass} ${labelTypeOnHoverClass}`}
                type="button"
                onClick={async () => {
                  refresh()
                  Navigation.NavigateToExternalWeb(
                    `https://www.protondb.com/app/${appId}`
                  )
                }}
              >
                <div>
                  {linuxSupport ? (
                    <IoLogoTux style={{ marginRight: 10 }} />
                  ) : (
                    <></>
                  )}
                  {/* The ProtonDB logo has a distracting background, so React's logo is being used as a close substitute */}
                  <FaReact />
                </div>
                <span>
                  {(() => {
                    const text = protonDBTier
                      ? settings.size === 'small' ||
                        (settings.size === 'minimalist' &&
                          settings.labelTypeOnHover !== 'regular')
                        ? t(`tierMin${protonDBTier}`)
                        : t(`tier${protonDBTier}`)
                      : t('noReport')
                    // Limit to 20 characters max
                    return text.length > 20 ? text.slice(0, 20) : text
                  })()}
                </span>
              </DeckButton>
            </div>

            {isValidAnalysis(analysis) &&
              settings.showAnalysisButton !== false && (
                <DeckButton
                  className={`protondb-decky-info-button ${sizeClass} ${analysis.working_status?.status === 'working' ? 'protondb-decky-info-working' : analysis.working_status?.status === 'not_working' ? 'protondb-decky-info-not-working' : ''}`}
                  type="button"
                  onClick={() => {
                    showModal(
                      <AnalysisErrorBoundary>
                        <AnalysisModal
                          analysis={analysis}
                          appId={appId as string}
                        />
                      </AnalysisErrorBoundary>
                    )
                  }}
                >
                  <div>
                    <FaChartBar />
                  </div>
                </DeckButton>
              )}

            {!settings.disableSubmit && !hideSubmit && (
              <DeckButton
                className={`protondb-decky-submit-button ${sizeClass} ${isLoggedIn === false ? 'protondb-decky-not-logged-in' : ''}`}
                type="button"
                onClick={async () => {
                  if (isLoggedIn === false) {
                    Navigation.NavigateToExternalWeb(
                      'https://www.protondb.com/profile'
                    )
                  } else {
                    Navigation.NavigateToExternalWeb(
                      `https://www.protondb.com/contribute?appId=${appId}`
                    )
                  }
                  setTimeout(() => {
                    recheckLoginStatus()
                  }, 2000)
                }}
              >
                <div>
                  <FaPaperPlane />
                </div>
              </DeckButton>
            )}
          </Focusable>
        </>
      )}
    </div>
  )
}
