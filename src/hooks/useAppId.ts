import { fetchNoCors } from '@decky/api'
import { useEffect, useState } from 'react'
import { appTypes } from '../constants'
import { useParams } from './useParams'

function cleanString(str: string) {
  return str
    .replace(/['"\u0040\u0026\u2122\u00ae]/g, '')
    .toLowerCase()
    .trim()
}

// Real Steam ids stay below this, non-Steam shortcuts have the high bit set
const NON_STEAM_ID_START = 0x80000000
const OVERVIEW_RETRY_MS = 500
const OVERVIEW_MAX_RETRIES = 20

const useAppId = () => {
  const [appId, setAppId] = useState<string>()
  const { appid: pathId } = useParams<{ appid: string }>()

  useEffect(() => {
    let ignore = false
    let retryTimeout: ReturnType<typeof setTimeout> | null = null
    async function getNonSteamAppId(gameName: string | undefined) {
      // Clear first, otherwise the id of the previous game stays during the lookup
      setAppId(undefined)
      if (!gameName) return

      try {
        const res = await fetchNoCors(
          `https://steamcommunity.com/actions/SearchApps/${encodeURIComponent(gameName)}`,
          {
            method: 'GET'
          }
        );

        if (res.status === 200) {
          const options = await res.json() as {
            appid: string
            name: string
          }[]
          if (ignore) return
          const cleanedGameName = cleanString(gameName)
          const appId = options.find((o) => {
            return o.name && cleanString(o.name) === cleanedGameName
          })?.appid
          setAppId(appId)
          return
        }
      } catch (error) {
       console.error(error);
      }
    }
    // Only plain positive numbers, the url value ends up in our requests
    const isSteamId =
      /^[1-9]\d*$/.test(pathId) && Number(pathId) < NON_STEAM_ID_START

    function resolveAppId(triesLeft: number) {
      const appDetails = appStore.GetAppOverviewByGameID(parseInt(pathId))
      if (!appDetails?.app_type) {
        // Steam has not always loaded the overview yet. The id from the url is
        // enough to start with, but we keep looking so the type gets checked too
        setAppId(isSteamId ? pathId : undefined)
        if (triesLeft > 0) {
          retryTimeout = setTimeout(
            () => resolveAppId(triesLeft - 1),
            OVERVIEW_RETRY_MS
          )
        }
        return
      }

      if (appTypes[appDetails.app_type as keyof typeof appTypes]) {
        setAppId(pathId)
      } else if (isSteamId) {
        // Soundtracks and such, they have no rating
        setAppId(undefined)
      } else {
        getNonSteamAppId(appDetails.display_name)
      }
    }

    if (pathId) {
      resolveAppId(OVERVIEW_MAX_RETRIES)
    } else {
      setAppId(undefined)
    }

    return () => {
      ignore = true
      if (retryTimeout) clearTimeout(retryTimeout)
    }
  }, [pathId])
  return appId
}

export default useAppId
