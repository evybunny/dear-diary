import { useState, useEffect, useRef } from 'react'
import { supabase } from './supabase'
import {
  Canvas,
  FabricImage,
  IText,
  Rect,
  Line,
  FabricObject,
  Circle,
  Triangle,
  Polygon,
  Path,
} from 'fabric'
import './App.css'

const STORAGE_KEY = 'dear-diary-pages-count'
const LEGACY_STORAGE_KEY = 'dear-diary-spread'
const getPageStorageKey = (page) => `dear-diary-spread-page-${page}`
const getDesignStorageKey = (page, side) => `dear-diary-design-${page}-${side}`
const STICKER_DB_NAME = 'dear-diary-sticker-library'
const STICKER_STORE_NAME = 'stickers'
const BOOK_WIDTH = 1200
const BOOK_HEIGHT = 600

// Extra properties are saved with Fabric objects so planner controls remain interactive after reload.
FabricObject.customProperties = [
  'plannerToggle',
  'plannerType',
  'plannerSide',
  'isPageBackground',
  'pageSide',
  'washiTape',
  'washiPattern',
]

// Page previews are intentionally disabled for now. Exporting a Fabric canvas
// with cross-origin sticker images can throw SecurityError in Safari and
// interrupt page creation. The diary data itself is still saved normally.
const createPageThumbnail = async (_savedData) => null

// STICKER DATABASE

const openStickerDatabase = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(STICKER_DB_NAME, 1)

    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STICKER_STORE_NAME)) {
        request.result.createObjectStore(STICKER_STORE_NAME, {
          keyPath: 'id'
        })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const getAllSavedStickers = async () => {
  const db = await openStickerDatabase()

  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STICKER_STORE_NAME, 'readonly')
      .objectStore(STICKER_STORE_NAME)
      .getAll()

    request.onsuccess = () => {
      resolve(request.result.sort((a, b) => b.createdAt - a.createdAt))
      db.close()
    }

    request.onerror = () => {
      reject(request.error)
      db.close()
    }
  })
}

const saveStickerToLibrary = async (sticker) => {
  const db = await openStickerDatabase()

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STICKER_STORE_NAME, 'readwrite')

    transaction.objectStore(STICKER_STORE_NAME).put(sticker)

    transaction.oncomplete = () => {
      resolve(sticker)
      db.close()
    }

    transaction.onerror = () => {
      reject(transaction.error)
      db.close()
    }
  })
}
// DIARY PAGE DATABASE

const DIARY_DB_NAME = 'dear-diary-database'
const DIARY_STORE_NAME = 'pages'

const openDiaryDatabase = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DIARY_DB_NAME, 1)

    request.onupgradeneeded = () => {
      const db = request.result

      if (!db.objectStoreNames.contains(DIARY_STORE_NAME)) {
        db.createObjectStore(DIARY_STORE_NAME, {
          keyPath: 'page',
        })
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

const saveDiaryPageToDB = async (page, data) => {
  const db = await openDiaryDatabase()

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(DIARY_STORE_NAME, 'readwrite')

    transaction.objectStore(DIARY_STORE_NAME).put({
      page,
      data,
      updatedAt: Date.now(),
    })

    transaction.oncomplete = () => {
      db.close()
      resolve()
    }

    transaction.onerror = () => {
      db.close()
      reject(transaction.error)
    }

    transaction.onabort = () => {
      db.close()
      reject(transaction.error)
    }
  })
}

const getDiaryPageFromDB = async (page) => {
  const db = await openDiaryDatabase()

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(DIARY_STORE_NAME, 'readonly')
    const request = transaction.objectStore(DIARY_STORE_NAME).get(page)

    request.onsuccess = () => {
      const result = request.result?.data ?? null
      db.close()
      resolve(result)
    }

    request.onerror = () => {
      db.close()
      reject(request.error)
    }

    transaction.onabort = () => {
      db.close()
      reject(transaction.error)
    }
  })
}

const deleteDiaryPageFromDB = async (page) => {
  const db = await openDiaryDatabase()

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(DIARY_STORE_NAME, 'readwrite')
    transaction.objectStore(DIARY_STORE_NAME).delete(page)

    transaction.oncomplete = () => {
      db.close()
      resolve()
    }

    transaction.onerror = () => {
      db.close()
      reject(transaction.error)
    }

    transaction.onabort = () => {
      db.close()
      reject(transaction.error)
    }
  })
}

const deleteStickerFromLibrary = async (id) => {
  const db = await openStickerDatabase()

  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STICKER_STORE_NAME, 'readwrite')
    transaction.objectStore(STICKER_STORE_NAME).delete(id)

    transaction.oncomplete = () => {
      db.close()
      resolve()
    }

    transaction.onerror = () => {
      db.close()
      reject(transaction.error)
    }

    transaction.onabort = () => {
      db.close()
      reject(transaction.error)
    }
  })
}

function App()
 {
  const [password, setPassword] = useState('')
  const [isOpen, setIsOpen] = useState(false)
  const [hasOpenedCover, setHasOpenedCover] = useState(false)
  const [isCoverSettingsOpen, setIsCoverSettingsOpen] = useState(false)
  const [coverCloudReady, setCoverCloudReady] = useState(false)

const [coverStickers, setCoverStickers] = useState([])
const [coverFont, setCoverFont] = useState(
  () => localStorage.getItem('dear-diary-cover-font') || 'Anastasia Script'
)
const coverCanvasElement = useRef(null)
const coverFabricCanvas = useRef(null)
const coverImageInput = useRef(null)

const [coverTitle, setCoverTitle] = useState(
  () => localStorage.getItem('dear-diary-cover-title') || 'Dear Diary'
)

const [coverSubtitle, setCoverSubtitle] = useState(
  () => localStorage.getItem('dear-diary-cover-subtitle') || 'a collection of little moments'
)

const [coverColor, setCoverColor] = useState(
  () => localStorage.getItem('dear-diary-cover-color') || '#ffc0cb'
)

const [coverTextColor, setCoverTextColor] = useState(
  () => localStorage.getItem('dear-diary-cover-text') || '#ffffff'
)
  const [authMode, setAuthMode] = useState('login')
const [username, setUsername] = useState('')
const [email, setEmail] = useState('')
const [loginIdentifier, setLoginIdentifier] = useState('')
const [confirmPassword, setConfirmPassword] = useState('')
const [authLoading, setAuthLoading] = useState(false)
const [authMessage, setAuthMessage] = useState('')
const [user, setUser] = useState(null)
useEffect(() => {
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    setUser(session?.user ?? null)
  })

  return () => subscription.unsubscribe()
}, [])

  const [pageCount, setPageCount] = useState(() => {
    const savedCount = Number(localStorage.getItem(STORAGE_KEY))
    return Number.isFinite(savedCount) && savedCount > 0 ? savedCount : 1
  })

  const [currentPage, setCurrentPage] = useState(1)
  const [isAddingPage, setIsAddingPage] = useState(false)
  const [flipImage, setFlipImage] = useState(null)
const [flipDirection, setFlipDirection] = useState('forward')
const [isFlipReady, setIsFlipReady] = useState(false)
const [isPageFlipping, setIsPageFlipping] = useState(false)
  const [pageWidth, setPageWidth] = useState(() => {
    const saved = Number(localStorage.getItem('dear-diary-page-width'))
    return Number.isFinite(saved) && saved >= 200 ? saved : 600
  })
  const [pageHeight, setPageHeight] = useState(() => {
    const saved = Number(localStorage.getItem('dear-diary-page-height'))
    return Number.isFinite(saved) && saved >= 200 ? saved : 600
  })
  // Notebook binding appearance is shared by every spread and saved locally.
  const [bindingStyle, setBindingStyle] = useState(
    () => localStorage.getItem('dear-diary-binding-style') || 'pink'
  )
  const [bindingColor, setBindingColor] = useState(
    () => localStorage.getItem('dear-diary-binding-color') || '#e99ab4'
  )
  const [bindingThickness, setBindingThickness] = useState(
    () => Number(localStorage.getItem('dear-diary-binding-thickness')) || 3
  )
  const [bindingSpacing, setBindingSpacing] = useState(
    () => Number(localStorage.getItem('dear-diary-binding-spacing')) || 22
  )
  const [activeSide, setActiveSide] = useState('left')
  const [paperColor, setPaperColor] = useState('#fffafa')
  const [paperTemplate, setPaperTemplate] = useState('plain')
  const [plannerType, setPlannerType] = useState('todo')
  const [pagePreviews, setPagePreviews] = useState({})
  const [fontFamily, setFontFamily] = useState('Cormorant Garamond')
  const [canUndo, setCanUndo] = useState(false)
const [canRedo, setCanRedo] = useState(false)
  const [selectedImage, setSelectedImage] = useState(null)
  const [cropEditor, setCropEditor] = useState(null)
  const [cropZoom, setCropZoom] = useState(1)
const [cropPosition, setCropPosition] = useState({ x: 0, y: 0 })

  const [customStickers, setCustomStickers] = useState([])
  const uploadExistingPages = async () => {
    if (!user) {
      alert('Please log in first.')
      return
    }
  
    try {
      for (let page = 1; page <= pageCount; page++) {
        const data = await getDiaryPageFromDB(page)
  
        if (!data) continue
  
        await saveDiaryPageToCloud(user.id, page, data)
      }
  
      alert('Your diary pages have been uploaded successfully!')
    } catch (error) {
      console.error('Cloud upload failed:', error)
      alert(`Upload failed: ${error.message}`)
    }
  }
  const handleAuth = async () => {
    setAuthMessage('')
  
    if (authMode === 'signup') {
      if (!username.trim() || !email.trim() || !password || !confirmPassword) {
        setAuthMessage('Please fill in all fields.')
        return
      }
  
      if (password !== confirmPassword) {
        setAuthMessage('Passwords do not match.')
        return
      }
  
      if (password.length < 8) {
        setAuthMessage('Password must be at least 8 characters.')
        return
      }
    }
  
    setAuthLoading(true)
  
    try {
      if (authMode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: {
              username: username.trim(),
            },
          },
        })
  
        if (error) throw error
  
        if (data.session) {
          setIsOpen(true)
        } else {
          setAuthMessage('Please check your email to confirm your account.')
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        })
  
        if (error) throw error
  
        setIsOpen(true)
      }
    } catch (error) {
      setAuthMessage(error.message)
    } finally {
      setAuthLoading(false)
    }
  }
  const [stickerCategory, setStickerCategory] = useState('Coquette')
  const [libraryCategory, setLibraryCategory] = useState('All')

  const canvasElement = useRef(null)
  const fabricCanvas = useRef(null)
  const fileInput = useRef(null)
  const stickerInput = useRef(null)
  const historyRef = useRef({})
const historyTimerRef = useRef(null)
const restoringHistoryRef = useRef(false)

  const currentPageRef = useRef(1)
  const pageCountRef = useRef(pageCount)
  const isAddingPageRef = useRef(false)
  const skipCurrentCleanupSave = useRef(false)
  const recordHistory = () => {
    if (restoringHistoryRef.current) return
  
    clearTimeout(historyTimerRef.current)
  
    historyTimerRef.current = setTimeout(() => {
      const editor = fabricCanvas.current
      if (!editor) return
  
      const snapshot = JSON.stringify(editor.toJSON())
  
      const history = historyRef.current[currentPage] || {
        snapshots: [],
        index: -1,
      }
  
      if (history.snapshots[history.index] === snapshot) return
  
      const snapshots = history.snapshots.slice(0, history.index + 1)
      snapshots.push(snapshot)
  
      if (snapshots.length > 50) snapshots.shift()
  
      const newHistory = {
        snapshots,
        index: snapshots.length - 1,
      }
  
      historyRef.current[currentPage] = newHistory
  
      setCanUndo(newHistory.index > 0)
      setCanRedo(false)
    }, 300)
  }
  const undo = async () => {
    const history = historyRef.current[currentPage]
    const editor = fabricCanvas.current
  
    if (!history || history.index <= 0 || !editor) return
  
    restoringHistoryRef.current = true
    history.index -= 1
  
    try {
      await editor.loadFromJSON(
        JSON.parse(history.snapshots[history.index])
      )
      
  
      editor.requestRenderAll()
  
      setCanUndo(history.index > 0)
      setCanRedo(true)
    } finally {
      restoringHistoryRef.current = false
    }
  }
  
  const redo = async () => {
    const history = historyRef.current[currentPage]
    const editor = fabricCanvas.current
  
    if (!history || history.index >= history.snapshots.length - 1 || !editor) return
  
    history.index += 1
    restoringHistoryRef.current = true
  
    try {
      await editor.loadFromJSON(
        JSON.parse(history.snapshots[history.index])
      )
  
      editor.requestRenderAll()
  
      setCanUndo(history.index > 0)
      setCanRedo(history.index < history.snapshots.length - 1)
    } finally {
      restoringHistoryRef.current = false
    }
  }

  useEffect(() => {
    localStorage.setItem('dear-diary-page-width', String(pageWidth))
    localStorage.setItem('dear-diary-page-height', String(pageHeight))
  }, [pageWidth, pageHeight])

  useEffect(() => {
    localStorage.setItem('dear-diary-binding-style', bindingStyle)
    localStorage.setItem('dear-diary-binding-color', bindingColor)
    localStorage.setItem('dear-diary-binding-thickness', String(bindingThickness))
    localStorage.setItem('dear-diary-binding-spacing', String(bindingSpacing))
  }, [bindingStyle, bindingColor, bindingThickness, bindingSpacing])

  useEffect(() => {
    currentPageRef.current = currentPage
    const savedDesign = localStorage.getItem(getDesignStorageKey(currentPage, activeSide))

    if (savedDesign) {
      try {
        const design = JSON.parse(savedDesign)
        setPaperTemplate(design.template || 'plain')
        setPaperColor(design.color || '#fffafa')
      } catch {
        // Keep the current controls if old design metadata is invalid.
      }
    } else {
      setPaperTemplate('plain')
      setPaperColor('#fffafa')
    }
  }, [currentPage, activeSide])

  useEffect(() => {
    pageCountRef.current = pageCount
    localStorage.setItem(STORAGE_KEY, String(pageCount))
  }, [pageCount])

  // LOAD PAGE PREVIEWS

  useEffect(() => {
    let cancelled = false

    const loadPreviews = async () => {
      const previews = {}

      for (let page = 1; page <= pageCount; page++) {
        const savedData = await getDiaryPageFromDB(page)

        if (!savedData) continue

        try {
          previews[page] = await createPageThumbnail(savedData)
        } catch (error) {
          console.error('Could not create page preview:', error)
        }
      }

      if (!cancelled) {
        setPagePreviews(previews)
      }
    }

    loadPreviews()

   return ( ) => {
      cancelled = true
    }
  }, [pageCount, isOpen])

// SAVE PERSONALIZED COVER TO SUPABASE

const saveCoverToCloud = async (userId, design) => {
  const { error } = await supabase
    .from('diary_covers')
    .upsert(
      {
        user_id: userId,
        design,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: 'user_id',
      }
    )

  if (error) throw error
}


// LOAD PERSONALIZED COVER FROM SUPABASE

const getCoverFromCloud = async (userId) => {
  const { data, error } = await supabase
    .from('diary_covers')
    .select('design')
    .eq('user_id', userId)
    .maybeSingle()

  if (error) throw error

  return data?.design || null
}

  const saveDiaryPageToCloud = async (userId, page, data) => {
    const { error } = await supabase
      .from('diary_pages')
      .upsert(
        {
          user_id: userId,
          page_number: page,
          data: JSON.parse(data),
          updated_at: new Date().toISOString(),
        },
        {
          onConflict: 'user_id,page_number',
        }
      )
  
    if (error) throw error
  }
  const getDiaryPageFromCloud = async (userId, page) => {
    const { data, error } = await supabase
      .from('diary_pages')
      .select('data')
      .eq('user_id', userId)
      .eq('page_number', page)
      .maybeSingle()
  
    if (error) throw error
  
    return data?.data ? JSON.stringify(data.data) : null
  }
  const deleteDiaryPageFromCloud = async (userId, page) => {
    const { error } = await supabase
      .from('diary_pages')
      .delete()
      .eq('user_id', userId)
      .eq('page_number', page)
  
    if (error) throw error
  }
  const uploadStickerToCloud = async (userId, sticker) => {
    const response = await fetch(sticker.src)
    const blob = await response.blob()
  
    const extension = blob.type.split('/')[1] || 'png'
    const filePath = `${userId}/stickers/${sticker.id}.${extension}`
  
    const { error: uploadError } = await supabase.storage
      .from('diary-assets')
      .upload(filePath, blob, {
        contentType: blob.type,
        upsert: true,
      })
  
      if (uploadError) {
        console.error('STORAGE ERROR:', uploadError)
        throw uploadError
      }
  
    const { error: databaseError } = await supabase
      .from('stickers')
      .upsert({
        id: sticker.id,
        user_id: userId,
        name: sticker.name,
        image_url: filePath,
        category: sticker.category,
      })
  
    if (databaseError) {
      console.error('DATABASE ERROR:', databaseError)
      throw databaseError
    }
  }
// LOAD STICKERS FROM SUPABASE

const getStickersFromCloud = async (userId) => {
  const { data, error } = await supabase
    .from('stickers')
    .select('*')
    .eq('user_id', userId)

  if (error) throw error

  const cloudStickers = await Promise.all(
    data.map(async (sticker) => {
      const { data: signedData, error: signedError } =
        await supabase.storage
          .from('diary-assets')
          .createSignedUrl(sticker.image_url, 3600)

      if (signedError) throw signedError

      return {
        id: sticker.id,
        name: sticker.name,
        src: signedData.signedUrl,
        category: sticker.category,
        createdAt: new Date(sticker.created_at).getTime(),
      }
    })
  )

  return cloudStickers
}
  const uploadExistingStickers = async () => {
    if (!user) {
      alert('Please log in first.')
      return
    }
    
  
    try {
      const stickers = await getAllSavedStickers()
  
      for (const sticker of stickers) {
        await uploadStickerToCloud(user.id, sticker)
      }
  
      alert(`${stickers.length} stickers uploaded successfully!`)
    } catch (error) {
      console.error('Sticker upload failed:', error)
      alert(`Sticker upload failed: ${error.message}`)
    }
  }
  // LOAD STICKER LIBRARY

useEffect(() => {
  let cancelled = false

  const loadStickers = async () => {
    try {
      const localStickers = await getAllSavedStickers()

      let cloudStickers = []

      if (user) {
        try {
          cloudStickers = await getStickersFromCloud(user.id)
        } catch (error) {
          console.error('Could not load cloud stickers:', error)
        }
      }

      const stickerMap = new Map()

      localStickers.forEach((sticker) => {
        stickerMap.set(sticker.id, sticker)
      })

      cloudStickers.forEach((sticker) => {
        stickerMap.set(sticker.id, sticker)
      })

      if (!cancelled) {
        setCustomStickers(
          Array.from(stickerMap.values()).sort(
            (a, b) => b.createdAt - a.createdAt
          )
        )
      }
    } catch (error) {
      console.error('Could not load sticker library:', error)
    }
  }

  loadStickers()

  return () => {
    cancelled = true
  }
}, [user])

// INITIALIZE PERSONALIZED COVER CANVAS
// AUTO SAVE COVER DETAILS

useEffect(() => {
  if (!coverCloudReady) return

  const saveDesign = async () => {
    try {
      const design = {
        canvas: coverFabricCanvas.current?.toJSON() || {},
        title: coverTitle,
        subtitle: coverSubtitle,
        color: coverColor,
        textColor: coverTextColor,
        font: coverFont,
      }

      localStorage.setItem(
        'dear-diary-cover-design',
        JSON.stringify(design)
      )

      if (user) {
        await saveCoverToCloud(user.id, design)
      }
    } catch (error) {
      console.error('Could not sync cover details:', error)
    }
  }

  const timer = setTimeout(saveDesign, 700)

  return () => clearTimeout(timer)
}, [
  coverTitle,
  coverSubtitle,
  coverColor,
  coverTextColor,
  coverFont,
  coverCloudReady,
  user,
])
useEffect(() => {
  if (!isOpen || hasOpenedCover || !coverCanvasElement.current) {
      setCoverCloudReady(false)
      return
    }
  
    setCoverCloudReady(false)

  const coverEditor = new Canvas(coverCanvasElement.current, {
    width: 336,
    height: 440,
    backgroundColor: coverColor,
    selection: true,
    preserveObjectStacking: true,
  })

  coverFabricCanvas.current = coverEditor

  let saveTimer
  let isReady = false

  const saveCover = () => {
    if (!isReady) return

    clearTimeout(saveTimer)

    saveTimer = setTimeout(async () => {
      try {
        const design = {
          canvas: coverEditor.toJSON(),
          title: coverTitle,
          subtitle: coverSubtitle,
          color: coverColor,
          textColor: coverTextColor,
          font: coverFont,
        }

        localStorage.setItem(
          'dear-diary-cover-design',
          JSON.stringify(design)
        )

        if (user) {
          await saveCoverToCloud(user.id, design)
        }
      } catch (error) {
        console.error('Could not save cover:', error)
      }
    }, 700)
  }

  const initializeCover = async () => {
    try {
      let design = null

      if (user) {
        try {
          design = await getCoverFromCloud(user.id)
        } catch (error) {
          console.error('Could not load cover from cloud:', error)
        }
      }

      if (!design) {
        const localDesign = localStorage.getItem(
          'dear-diary-cover-design'
        )

        if (localDesign) {
          design = JSON.parse(localDesign)
        }
      }

      if (design) {
        if (design.canvas) {
          // Older cover designs may contain expired Supabase signed URLs.
          // Refresh those URLs from their permanent Storage object paths.
          let canvasDesign = design.canvas

          if (user && Array.isArray(canvasDesign.objects)) {
            canvasDesign = {
              ...canvasDesign,
              objects: await Promise.all(
                canvasDesign.objects.map(async (object) => {
                  if (
                    typeof object.src !== 'string' ||
                    !object.src.includes('/storage/v1/object/sign/diary-assets/')
                  ) {
                    return object
                  }

                  try {
                    const savedUrl = new URL(object.src)
                    const marker = '/storage/v1/object/sign/diary-assets/'
                    const markerIndex = savedUrl.pathname.indexOf(marker)
                    if (markerIndex === -1) return object

                    const storagePath = decodeURIComponent(
                      savedUrl.pathname.slice(markerIndex + marker.length)
                    )

                    const { data: refreshed, error: refreshError } =
                      await supabase.storage
                        .from('diary-assets')
                        .createSignedUrl(storagePath, 3600)

                    if (refreshError || !refreshed?.signedUrl) {
                      console.warn('Could not refresh a saved cover sticker URL:', refreshError)
                      return object
                    }

                    return { ...object, src: refreshed.signedUrl }
                  } catch (refreshError) {
                    console.warn('Could not refresh a saved cover sticker URL:', refreshError)
                    return object
                  }
                })
              ),
            }
          }

          await coverEditor.loadFromJSON(canvasDesign)

          if (design.title) setCoverTitle(design.title)
          if (design.subtitle) setCoverSubtitle(design.subtitle)
          if (design.color) setCoverColor(design.color)
          if (design.textColor) setCoverTextColor(design.textColor)
          if (design.font) setCoverFont(design.font)
        } else {
          // Restore older locally saved Fabric designs.
          await coverEditor.loadFromJSON(design)
        }
      }

      coverEditor.backgroundColor = coverColor
      coverEditor.requestRenderAll()

      isReady = true
      setCoverCloudReady(true)

      coverEditor.on('object:added', saveCover)
      coverEditor.on('object:modified', saveCover)
      coverEditor.on('object:removed', saveCover)

    } catch (error) {
      console.error('Could not initialize cover:', error)
    }
  }

  initializeCover()

  return () => {
    clearTimeout(saveTimer)

    if (isReady) {
      const design = {
        canvas: coverEditor.toJSON(),
        title: coverTitle,
        subtitle: coverSubtitle,
        color: coverColor,
        textColor: coverTextColor,
        font: coverFont,
      }

      localStorage.setItem(
        'dear-diary-cover-design',
        JSON.stringify(design)
      )
    }

    coverFabricCanvas.current = null
    coverEditor.dispose()
  }

}, [isOpen, hasOpenedCover, user])


// UPDATE COVER CANVAS BACKGROUND

useEffect(() => {
  const editor = coverFabricCanvas.current
  if (!editor) return

  editor.backgroundColor = coverColor
  editor.requestRenderAll()
}, [coverColor])


  // INITIALIZE CANVAS
  useEffect(() => {
    if (!isOpen || !canvasElement.current) return

    const editor = new Canvas(canvasElement.current, {
      width: pageWidth * 2,
      height: pageHeight,
      backgroundColor: '#fffafa',
      selection: true,
      preserveObjectStacking: true,
    })

    fabricCanvas.current = editor

    let saveTimer
    const pageStorageKey = getPageStorageKey(currentPage)

    const save = () => {
      clearTimeout(saveTimer)

      saveTimer = setTimeout(async () => {
        try {
          const savedData = JSON.stringify(editor.toJSON())
          await saveDiaryPageToDB(currentPage, savedData)

          if (user) {
            await saveDiaryPageToCloud(user.id, currentPage, savedData)
          }
        } catch (error) {
          console.error('Could not save diary page:', error)
        }
      }, 500)
    }

    const initialize = async () => {
      try {
        let saved = null

// The local IndexedDB copy is the most recently autosaved version.
saved = await getDiaryPageFromDB(currentPage)

// Use the cloud copy only when no local copy exists.
if (!saved && user) {
  saved = await getDiaryPageFromCloud(user.id, currentPage)

  if (saved) {
    await saveDiaryPageToDB(currentPage, saved)
  }
}

        if (!saved) {
          saved = localStorage.getItem(pageStorageKey)

          if (!saved && currentPage === 1) {
            saved = localStorage.getItem(LEGACY_STORAGE_KEY)
          }

          if (saved) {
            await saveDiaryPageToDB(currentPage, saved)
          }
        }

        if (saved) {
          await editor.loadFromJSON(JSON.parse(saved))
          // Restore background locks after loading a saved page.
editor.getObjects().forEach((object) => {
  if (object.isPageBackground !== true) return

  object.set({
    selectable: false,
    evented: false,
    hasControls: false,
    hasBorders: false,
    lockMovementX: true,
    lockMovementY: true,
    lockScalingX: true,
    lockScalingY: true,
    lockRotation: true,
  })
})

editor.discardActiveObject()
editor.requestRenderAll()
        }
         

        editor.requestRenderAll()
        setIsFlipReady(true)
        

// Create the initial history snapshot immediately
const initialSnapshot = JSON.stringify(editor.toJSON())

historyRef.current[currentPage] = {
  snapshots: [initialSnapshot],
  index: 0,
}

setCanUndo(false)
setCanRedo(false)

editor.on('object:added', save)
editor.on('object:modified', save)
editor.on('object:removed', save)
        editor.on('object:added', recordHistory)
editor.on('object:modified', recordHistory)
editor.on('object:removed', recordHistory)
        // Track selected images for the crop tool.
const updateSelectedImage = (event) => {
  const selected = event.selected?.[0] || editor.getActiveObject()

  setSelectedImage(
    selected instanceof FabricImage ? selected : null
  )
}

editor.on('selection:created', updateSelectedImage)
editor.on('selection:updated', updateSelectedImage)
editor.on('selection:cleared', () => setSelectedImage(null))

        // Interactive planner checkboxes and water/habit tracker cells.
        editor.on('mouse:down', (event) => {
          const target = event.target
          if (!target || !target.plannerToggle) return

          if (target.text.startsWith('□ ')) {
            target.set('text', `☑ ${target.text.slice(2)}`)
          } else if (target.text.startsWith('☑ ')) {
            target.set('text', `□ ${target.text.slice(2)}`)
          } else {
            target.set('text', target.text === '□' ? '☑' : '□')
          }

          target.set(
            'fill',
            target.text.startsWith('☑') ? '#c77c9c' : '#b87891'
          )

          editor.requestRenderAll()
         
          save()
        })
      } catch (error) {
        console.error('Could not initialize diary page:', error)
      }
    }

    initialize()

    return () => {
      clearTimeout(saveTimer)

      if (!skipCurrentCleanupSave.current) {
        const savedData = JSON.stringify(editor.toJSON())

        saveDiaryPageToDB(currentPage, savedData)
          .then(async () => {
            if (user) {
              await saveDiaryPageToCloud(user.id, currentPage, savedData)
            }
          })
          .catch((error) => {
            console.error('Could not save diary page:', error)
          })
      }

      skipCurrentCleanupSave.current = false
      fabricCanvas.current = null
      editor.dispose()
    }
  }, [isOpen, hasOpenedCover, currentPage, pageWidth, pageHeight])

  // PAGE-SIDE HELPERS AND PAPER TEMPLATES

  const getSideLeft = (side = activeSide) =>
  side === 'left' ? 0 : pageWidth

  const applyPaperTemplate = async (template, color = paperColor) => {
    const editor = fabricCanvas.current
    if (!editor) return
  
    const side = activeSide
    const left = getSideLeft(side)
  
    // Remove only the old background of the selected page.
    // Normal rectangles, photos, stickers and text are preserved.
    const oldBackgrounds = editor.getObjects().filter(
      (object) =>
        object.isPageBackground === true &&
        object.pageSide === side
    )
  
    oldBackgrounds.forEach((object) => editor.remove(object))
  
    // Create a fixed page background.
    const background = new Rect({
      left,
      top: 0,
      width: pageWidth,
      height: pageHeight,
      originX: 'left',
      originY: 'top',
  
      fill: color,
      stroke: 'transparent',
      strokeWidth: 0,
  
      selectable: false,
      evented: false,
      hasControls: false,
      hasBorders: false,
  
      lockMovementX: true,
      lockMovementY: true,
      lockScalingX: true,
      lockScalingY: true,
      lockRotation: true,
  
      isPageBackground: true,
      pageSide: side,
    })
  
    editor.add(background)
  
    const addLine = (x1, y1, x2, y2, stroke, opacity = 0.8) => {
      const line = new Line(
        [x1, y1, x2, y2],
        {
          stroke,
          opacity,
          strokeWidth: 1,
  
          selectable: false,
          evented: false,
  
          lockMovementX: true,
          lockMovementY: true,
  
          isPageBackground: true,
          pageSide: side,
        }
      )
  
      editor.add(line)
    }
  
    // Lined paper
    if (template === 'lined' || template === 'planner') {
      for (let y = 42; y < pageHeight - 10; y += 28) {
        addLine(
          left + 12,
          y,
          left + pageWidth - 12,
          y,
          '#e7cbd4'
        )
      }
    }
  
    // Grid paper
    if (template === 'grid') {
      for (let x = 20; x < pageWidth; x += 25) {
        addLine(
          left + x,
          0,
          left + x,
          pageHeight,
          '#ead8dd',
          0.55
        )
      }
  
      for (let y = 20; y < pageHeight; y += 25) {
        addLine(
          left,
          y,
          left + pageWidth,
          y,
          '#ead8dd',
          0.55
        )
      }
    }
  
    // Dotted paper
    if (template === 'dotted') {
      for (let x = 22; x < pageWidth; x += 22) {
        for (let y = 22; y < pageHeight; y += 22) {
          const dot = new Circle({
            left: left + x,
            top: y,
            radius: 1.5,
            fill: '#dcbac6',
  
            selectable: false,
            evented: false,
  
            isPageBackground: true,
            pageSide: side,
          })
  
          editor.add(dot)
        }
      }
    }
  
    // Margin paper
    if (template === 'margin') {
      addLine(
        left + 48,
        0,
        left + 48,
        pageHeight,
        '#e6aebd'
      )
  
      for (let y = 42; y < pageHeight - 10; y += 28) {
        addLine(
          left + 12,
          y,
          left + pageWidth - 12,
          y,
          '#ead8dd'
        )
      }
    }
  
    // Keep all background elements behind diary content.
    const backgrounds = editor.getObjects().filter(
      (object) =>
        object.isPageBackground === true &&
        object.pageSide === side
    )
  
    backgrounds.reverse().forEach((object) => {
      editor.sendObjectToBack(object)
    })
  
    editor.discardActiveObject()
    editor.requestRenderAll()
  
    setPaperTemplate(template)
    setPaperColor(color)
  
    localStorage.setItem(
      getDesignStorageKey(currentPageRef.current, side),
      JSON.stringify({ template, color })
    )
  
    recordHistory()
  
    const savedData = JSON.stringify(editor.toJSON())

    await saveDiaryPageToDB(
      currentPageRef.current,
      savedData
    )
    
    if (user) {
      await saveDiaryPageToCloud(
        user.id,
        currentPageRef.current,
        savedData
      )
    }
  }

  const selectSide = (side) => {
    setActiveSide(side)

    const savedDesign = localStorage.getItem(
      getDesignStorageKey(currentPageRef.current, side)
    )

    if (savedDesign) {
      try {
        const design = JSON.parse(savedDesign)
        setPaperTemplate(design.template || 'plain')
        setPaperColor(design.color || '#fffafa')
      } catch {
        setPaperTemplate('plain')
        setPaperColor('#fffafa')
      }
    } else {
      setPaperTemplate('plain')
      setPaperColor('#fffafa')
    }
  }

  const addPlannerText = (text, x, y, options = {}) => {
    const editor = fabricCanvas.current
    if (!editor) return null

    const object = new IText(text, {
      left: x,
      top: y,
      fontFamily: options.fontFamily || 'Cormorant Garamond',
      fontSize: options.fontSize || 23,
      fill: options.fill || '#9f657c',
      fontWeight: options.fontWeight || 'normal',
      selectable: true,
      editable: true,
      ...options,
    })

    editor.add(object)
    return object
  }
  const addPlanner = (type = plannerType) => {
    const editor = fabricCanvas.current
    if (!editor) return

    const left = getSideLeft(activeSide) + 38
    const top = 38
    const titleStyle = {
      fontSize: 30,
      fill: '#c77c9c',
      fontWeight: 'bold',
    }

    const addToggle = (label, x, y, size = 22) => {
      const box = new IText('□', {
        left: x,
        top: y,
        fontFamily: 'Arial',
        fontSize: size,
        fill: '#b87891',
        plannerToggle: true,
        plannerType: type,
        plannerSide: activeSide,
        selectable: false,
        evented: true,
      })

      editor.add(box)

      if (label) {
        addPlannerText(label, x + 30, y + 1, {
          fontSize: 20,
          fill: '#9f657c',
        })
      }
    }

    if (type === 'todo') {
      addPlannerText('TO-DO LIST', left, top, titleStyle)

      addPlannerText(
        'Date: __________________',
        left,
        top + 48,
        { fontSize: 18 }
      )

      for (let i = 0; i < 8; i++) {
        addToggle(
          'Write a task...',
          left,
          top + 92 + i * 48
        )
      }

    } else if (type === 'water') {
      addPlannerText('WATER TRACKER', left, top, titleStyle)

      addPlannerText(
        'Daily goal: 8 glasses',
        left,
        top + 50,
        { fontSize: 21 }
      )

      for (let i = 0; i < 8; i++) {
        const x = left + (i % 4) * 118
        const y = top + 115 + Math.floor(i / 4) * 105

        const glass = new IText('□', {
          left: x,
          top: y,
          fontFamily: 'Arial',
          fontSize: 48,
          fill: '#8fb9c8',
          plannerToggle: true,
          plannerType: type,
          plannerSide: activeSide,
          selectable: false,
          evented: true,
        })

        editor.add(glass)

        addPlannerText(
          `${i + 1}`,
          x + 15,
          y + 53,
          { fontSize: 16, fill: '#8fb9c8' }
        )
      }

    } else if (type === 'habit') {
      addPlannerText('HABIT TRACKER', left, top, titleStyle)

      addPlannerText(
        'Habit',
        left,
        top + 54,
        { fontSize: 18, fontWeight: 'bold' }
      )

      const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

      days.forEach((day, i) => {
        addPlannerText(
          day,
          left + 190 + i * 45,
          top + 54,
          { fontSize: 17 }
        )
      })

      for (let row = 0; row < 6; row++) {
        addPlannerText(
          'My habit',
          left,
          top + 95 + row * 55,
          { fontSize: 18 }
        )

        for (let col = 0; col < 7; col++) {
          const cell = new IText('□', {
            left: left + 190 + col * 45,
            top: top + 92 + row * 55,
            fontFamily: 'Arial',
            fontSize: 22,
            fill: '#b87891',
            plannerToggle: true,
            plannerType: type,
            plannerSide: activeSide,
            selectable: false,
            evented: true,
          })

          editor.add(cell)
        }
      }

    } else if (type === 'mood') {
      addPlannerText('MOOD TRACKER', left, top, titleStyle)

      addPlannerText(
        'How am I feeling today?',
        left,
        top + 55,
        { fontSize: 21 }
      )

        ;[
          'Happy  ♡',
          'Calm  ✿',
          'Tired  ☁',
          'Anxious  ☆',
          'Sad  ♧',
          'Excited  ✧',
        ].forEach((mood, i) => {
          const choice = new IText(`□ ${mood}`, {
            left: left + (i % 2) * 245,
            top: top + 115 + Math.floor(i / 2) * 90,
            fontFamily: 'Cormorant Garamond',
            fontSize: 23,
            fill: '#b87891',
            backgroundColor: '#fff0f5',
            padding: 8,
            plannerToggle: true,
            plannerType: type,
            plannerSide: activeSide,
            selectable: false,
            evented: true,
          })

          editor.add(choice)
        })

      addPlannerText(
        'Notes:',
        left,
        top + 405,
        { fontSize: 20 }
      )

      addPlannerText(
        'Write how your day went...',
        left,
        top + 445,
        { fontSize: 18, fill: '#b87891' }
      )

    } else if (type === 'goals') {
      addPlannerText('MY GOALS', left, top, titleStyle)

      for (let i = 0; i < 5; i++) {
        addPlannerText(
          `${i + 1}. My goal:`,
          left,
          top + 75 + i * 88,
          { fontSize: 21 }
        )

        addPlannerText(
          'Progress: ________',
          left + 20,
          top + 108 + i * 88,
          { fontSize: 17, fill: '#b87891' }
        )
      }

    } else if (type === 'calendar') {
      const now = new Date()

      const month = now.toLocaleString('en-US', {
        month: 'long',
        year: 'numeric',
      })

      addPlannerText(
        month.toUpperCase(),
        left,
        top,
        titleStyle
      )

      const days = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

      days.forEach((day, i) => {
        addPlannerText(
          day,
          left + i * 73,
          top + 65,
          { fontSize: 18, fontWeight: 'bold' }
        )
      })

      const firstDay = (
        new Date(now.getFullYear(), now.getMonth(), 1).getDay() + 6
      ) % 7

      const totalDays = new Date(
        now.getFullYear(),
        now.getMonth() + 1,
        0
      ).getDate()

      for (let day = 1; day <= totalDays; day++) {
        const index = firstDay + day - 1

        addPlannerText(
          String(day),
          left + (index % 7) * 73,
          top + 105 + Math.floor(index / 7) * 65,
          { fontSize: 19 }
        )
      }

      addPlannerText(
        'Important dates / notes:',
        left,
        top + 465,
        { fontSize: 18 }
      )
    }

    editor.requestRenderAll()

    saveDiaryPageToDB(
      currentPageRef.current,
      JSON.stringify(editor.toJSON())
    ).catch((error) => {
      console.error('Could not save diary page:', error)
    })
  }

  // ADD TEXT
  const addText = () => {
    const editor = fabricCanvas.current
    if (!editor) return

    const text = new IText('Write your thoughts...', {
      left: getSideLeft() + 120,
      top: 120,
      fontFamily,
      fontSize: 32,
      fill: '#ffb5c5',
      editable: true,
    })

    editor.add(text)
    editor.setActiveObject(text)
    editor.requestRenderAll()
  }

  // ADD BUILT-IN STICKER

  const addSticker = (symbol) => {
    const editor = fabricCanvas.current
    if (!editor) return

    const sticker = new IText(symbol, {
      left: getSideLeft() + 80 + Math.random() * 350,
      top: 150 + Math.random() * 300,
      fontFamily: 'Arial',
      fontSize: 65,
      fill: '#ffb5c5',
    })
    editor.add(sticker)
    editor.setActiveObject(sticker)
    editor.requestRenderAll()
  }
  // ADD WASHI TAPE

  const addWashiTape = (color, pattern = 'plain') => {
    const editor = fabricCanvas.current
    if (!editor) return

    const tape = new Rect({
      left: getSideLeft() + 100,
      top: 180,
      width: 220,
      height: 45,
      fill: color,
      opacity: 0.75,
      angle: -3,
      rx: 2,
      ry: 2,
      stroke: '#ffffff',
      strokeWidth: 1,
      transparentCorners: false,
      cornerStyle: 'circle',
    })

    tape.set({
      washiTape: true,
      washiPattern: pattern,
    })

    editor.add(tape)
    editor.setActiveObject(tape)
    editor.requestRenderAll()
  }
  // ADD IMAGE

const addImageToCanvas = async (source, maxWidth = 350) => {
  const editor = fabricCanvas.current
  if (!editor) return

  const image = await FabricImage.fromURL(source)

  image.set({
    left: getSideLeft() + 100,
    top: 100,
    cornerStyle: 'circle',
    transparentCorners: false,
  })

  image.scaleToWidth(
    Math.min(maxWidth, image.width || maxWidth)
  )

  editor.add(image)
  editor.setActiveObject(image)
  setSelectedImage(image)
  editor.requestRenderAll()

}

// IMAGE SHAPE MASKS
// APPLY PHOTO CROP

const confirmCrop = async () => {
  const editor = fabricCanvas.current
  const image = cropEditor?.image

  if (!editor || !image) return

  try {
    const size = 280
    const preview = document.querySelector('.crop-preview')
    if (!preview) return

    const output = document.createElement('canvas')
    output.width = size
    output.height = size

    const ctx = output.getContext('2d')
    const source = new Image()

    source.src = image.getSrc()

    await new Promise((resolve, reject) => {
      source.onload = resolve
      source.onerror = reject
    })

    const shape = cropEditor.shape

    ctx.save()

    if (shape === 'circle') {
      ctx.beginPath()
      ctx.arc(140, 140, 140, 0, Math.PI * 2)
      ctx.clip()
    } else if (shape === 'triangle') {
      ctx.beginPath()
      ctx.moveTo(140, 0)
      ctx.lineTo(0, 280)
      ctx.lineTo(280, 280)
      ctx.closePath()
      ctx.clip()
    } else if (shape === 'star') {
      ctx.beginPath()
      for (let i = 0; i < 10; i++) {
        const angle = Math.PI / 5 * i - Math.PI / 2
        const radius = i % 2 === 0 ? 140 : 62
        const x = 140 + Math.cos(angle) * radius
        const y = 140 + Math.sin(angle) * radius
        if (i === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.closePath()
      ctx.clip()
    } else if (shape === 'heart') {
      ctx.beginPath()
      ctx.moveTo(140, 250)
      ctx.bezierCurveTo(110, 220, 0, 150, 0, 85)
      ctx.bezierCurveTo(0, 0, 100, 0, 140, 65)
      ctx.bezierCurveTo(180, 0, 280, 0, 280, 85)
      ctx.bezierCurveTo(280, 150, 170, 220, 140, 250)
      ctx.clip()
    }

    const scale = Math.min(
      size / source.width,
      size / source.height
    ) * cropZoom

    const width = source.width * scale
    const height = source.height * scale

    const x = (size - width) / 2 + cropPosition.x
    const y = (size - height) / 2 + cropPosition.y

    ctx.drawImage(source, x, y, width, height)
    ctx.restore()

    const croppedSource = output.toDataURL('image/png')
    const croppedImage = await FabricImage.fromURL(croppedSource)

    const oldWidth = image.width * image.scaleX
    const oldHeight = image.height * image.scaleY

    croppedImage.set({
      left: image.left,
      top: image.top,
      scaleX: oldWidth / size,
      scaleY: oldHeight / size,
      angle: image.angle,
      originX: image.originX,
      originY: image.originY,
    })

    editor.remove(image)
    editor.add(croppedImage)
    editor.setActiveObject(croppedImage)

    setSelectedImage(croppedImage)
    setCropEditor(null)

    editor.requestRenderAll()

  } catch (error) {
    console.error('Crop failed:', error)
    alert('Could not crop this image.')
  }
}
// OPEN CROP EDITOR

const openCropEditor = (shape) => {
  if (!selectedImage) return

  setCropZoom(1)
  setCropPosition({ x: 0, y: 0 })

  setCropEditor({
    image: selectedImage,
    shape: shape,
  })
}
const applyImageMask = (shape) => {
  const editor = fabricCanvas.current
  const image = selectedImage

  if (!editor || !image) return

  const width = image.width
  const height = image.height

  let mask

  if (shape === 'circle') {
    mask = new Circle({
      radius: Math.min(width, height) / 2,
      originX: 'center',
      originY: 'center',
    })
  }

  if (shape === 'square') {
    const size = Math.min(width, height)

    mask = new Rect({
      width: size,
      height: size,
      originX: 'center',
      originY: 'center',
    })
  }

  if (shape === 'rectangle') {
    mask = new Rect({
      width,
      height,
      originX: 'center',
      originY: 'center',
    })
  }

  if (shape === 'triangle') {
    mask = new Triangle({
      width,
      height,
      originX: 'center',
      originY: 'center',
    })
  }

  if (shape === 'star') {
    const points = []

    for (let i = 0; i < 10; i++) {
      const angle = (Math.PI / 5) * i - Math.PI / 2
      const radius = i % 2 === 0 ? 50 : 22

      points.push({
        x: 50 + Math.cos(angle) * radius,
        y: 50 + Math.sin(angle) * radius,
      })
    }

    mask = new Polygon(points, {
      originX: 'center',
      originY: 'center',
      scaleX: width / 100,
      scaleY: height / 100,
    })
  }

  if (shape === 'heart') {
    mask = new Path(
      'M 50 90 C 40 80 5 55 5 30 C 5 5 35 0 50 25 C 65 0 95 5 95 30 C 95 55 60 80 50 90 Z',
      {
        originX: 'center',
        originY: 'center',
        scaleX: width / 100,
        scaleY: height / 100,
      }
    )
  }

  if (!mask) return

  image.set('clipPath', mask)
  editor.setActiveObject(image)
  editor.requestRenderAll()
  editor.fire('object:modified', { target: image })
}
  // PASTE IMAGE FROM CLIPBOARD
  useEffect(() => {
    const handlePaste = async (event) => {
      const editor = fabricCanvas.current
      if (!editor || !isOpen) return

      const items = event.clipboardData?.items
      if (!items) return

      for (const item of items) {
        if (item.type.startsWith('image/')) {
          event.preventDefault()

          const file = item.getAsFile()
          if (!file) return

          const reader = new FileReader()

          reader.onload = async () => {
            await addImageToCanvas(reader.result, 350)
          }

          reader.readAsDataURL(file)
          return
        }
      }
    }

    window.addEventListener('paste', handlePaste)

    return () => {
      window.removeEventListener('paste', handlePaste)
    }
  }, [isOpen])
  // UPLOAD PHOTO

  const uploadPhoto = (event) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (!file.type.startsWith('image/')) {
      alert('Please select an image file.')
      event.target.value = ''
      return
    }

    const reader = new FileReader()

    reader.onload = async () => {
      try {
        await addImageToCanvas(reader.result, 350)
      } catch (error) {
        console.error(error)
        alert('Could not upload image.')
      }
    }

    reader.onerror = () => {
      alert('Could not read this image.')
    }

    reader.readAsDataURL(file)
    event.target.value = ''
  }

  // UPLOAD STICKER

  const uploadSticker = (event) => {
    const file = event.target.files?.[0]
    if (!file) return

    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      alert('Please select a PNG, JPG or WEBP image.')
      event.target.value = ''
      return
    }

    const reader = new FileReader()

    reader.onload = async () => {
      try {
        const stickerRecord = {
          id: globalThis.crypto?.randomUUID
            ? crypto.randomUUID()
            : `${Date.now()}-${Math.random().toString(16).slice(2)}`,

          name: file.name,
          src: reader.result,
          category: stickerCategory,
          createdAt: Date.now(),
        }

        await saveStickerToLibrary(stickerRecord)
        console.log('CURRENT USER:', user)

if (user) {
  console.log('STARTING STICKER UPLOAD...')
  await uploadStickerToCloud(user.id, stickerRecord)
  console.log('STICKER UPLOAD SUCCESS!')
} else {
  console.log('NO USER — STICKER NOT UPLOADED')
}

        setCustomStickers((current) => [
          stickerRecord,
          ...current
        ])

        await addImageToCanvas(stickerRecord.src, 180)

      } catch (error) {
        console.error(error)
        alert('Could not save this sticker. Please try a smaller image.')
      }
    }

    reader.onerror = () => {
      alert('Could not read this sticker.')
    }

    reader.readAsDataURL(file)
    event.target.value = ''
  }
// ADD STICKER TO COVER

const addStickerToCover = async (sticker) => {
  const editor = coverFabricCanvas.current
  if (!editor) return

  try {
    // Embed the sticker bytes in the cover design. The sticker library may
    // supply a temporary Supabase signed URL that expires after one hour.
    const response = await fetch(sticker.src)
    if (!response.ok) {
      throw new Error(`Sticker image request failed (${response.status}).`)
    }

    const blob = await response.blob()
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = () => reject(reader.error || new Error('Could not read sticker image.'))
      reader.readAsDataURL(blob)
    })

    const image = await FabricImage.fromURL(dataUrl)

    image.set({
      left: 80,
      top: 100,
      cornerStyle: 'circle',
      transparentCorners: false,
    })

    image.scaleToWidth(Math.min(110, image.width || 110))
    editor.add(image)
    editor.setActiveObject(image)
    editor.requestRenderAll()
  } catch (error) {
    console.error('Could not add cover sticker:', error)
    alert(`Could not add this cover sticker: ${error?.message || error}`)
  }
}
  // ADD SAVED STICKER TO PAGE

  const addLibrarySticker = async (sticker) => {
    try {
      await addImageToCanvas(sticker.src, 180)
    } catch (error) {
      console.error(error)
      alert('Could not add this sticker to the page.')
    }
  }

  // DELETE STICKER FROM LIBRARY

  const removeLibrarySticker = async (event, stickerId) => {
    event.stopPropagation()

    const confirmed = window.confirm(
      'Remove this sticker from your library?'
    )

    if (!confirmed) return

    try {
      await deleteStickerFromLibrary(stickerId)

      setCustomStickers((current) =>
        current.filter((sticker) => sticker.id !== stickerId)
      )

    } catch (error) {
      console.error(error)
      alert('Could not delete this sticker.')
    }
  }

  // DELETE SELECTED OBJECT

  // DELETE SELECTED OBJECT

  const deleteSelected = () => {
    const editor = fabricCanvas.current
    if (!editor) return

    const selectedObjects = editor.getActiveObjects()

    if (!selectedObjects || selectedObjects.length === 0) {
      return
    }

    selectedObjects.forEach((object) => {
      if (!object.isPageBackground) {
        editor.remove(object)
      }
    })

    editor.discardActiveObject()
    editor.requestRenderAll()

    saveDiaryPageToDB(
      currentPageRef.current,
      JSON.stringify(editor.toJSON())
      ).catch((error) => {
        console.error('Could not save diary page:', error)
      })
    }
  
    // DELETE KEYBOARD SHORTCUT
  
    useEffect(() => {
      if (!isOpen) return

      const handleDeleteKey = (event) => {
        if (event.key !== 'Delete' && event.key !== 'Backspace') {
          return
        }

        const target = event.target

        // Do not delete while typing in an input or text editor.
        if (
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable
        ) {
          return
        }

        const editor = fabricCanvas.current
        if (!editor) return

        const activeObject = editor.getActiveObject()

        // Allow normal text editing.
        if (activeObject?.isEditing) return

        event.preventDefault()
        deleteSelected()
      }

      window.addEventListener('keydown', handleDeleteKey)

      return () => {
        window.removeEventListener('keydown', handleDeleteKey)
      }
    }, [isOpen])
    // SAVE DIARY

    const saveDiary = async () => {
      const editor = fabricCanvas.current
      if (!editor) return

      try {
        const savedData = JSON.stringify(editor.toJSON())

        await saveDiaryPageToDB(currentPageRef.current, savedData)
        if (user) {
          await saveDiaryPageToCloud(
            user.id,
            currentPageRef.current,
            savedData
          )
        }

        alert(`Page ${currentPageRef.current} has been saved!`)
      } catch (error) {
        console.error('Could not save diary:', error)
        alert('Could not save this page. Please try again.')
      }
    }

    // PAGE NAVIGATION

    
const saveCurrentPage = async () => {
  const editor = fabricCanvas.current
  if (!editor) throw new Error('The diary editor is not ready.')

  // Save the actual page data only. Do not export a canvas thumbnail here:
  // Safari can reject toDataURL() when a page contains cross-origin images.
  const savedData = JSON.stringify(editor.toJSON())

  await saveDiaryPageToDB(currentPageRef.current, savedData)

  if (user) {
    try {
      await saveDiaryPageToCloud(user.id, currentPageRef.current, savedData)
    } catch (cloudError) {
      console.warn('Page saved locally, but cloud sync failed:', cloudError)
    }
  }
}

// MOVE BETWEEN EXISTING PAGES
const goToPage = async (targetPage) => {
  const requestedPage = Number(targetPage)

  if (
    !Number.isInteger(requestedPage) ||
    requestedPage < 1 ||
    requestedPage > pageCountRef.current ||
    requestedPage === currentPageRef.current
  ) {
    return
  }

  try {
    // Save the page currently on screen before changing the page state.
    await saveCurrentPage()
    setActiveSide('left')
    setCurrentPage(requestedPage)
  } catch (error) {
    console.error('Could not change diary page:', error)
    alert(`Could not open that page: ${error?.message || error}`)
  }
}

// ADD NEW PAGE
const addNewPage = async () => {
  // Prevent rapid/double clicks from starting two page-creation operations.
  if (isAddingPageRef.current) return

  isAddingPageRef.current = true
  setIsAddingPage(true)

  try {
    await saveCurrentPage()

    const newPage = pageCountRef.current + 1
    const editor = fabricCanvas.current
    if (!editor) throw new Error('The diary editor is not ready.')

    // Create a genuinely blank record instead of deleting and reopening a
    // possibly stale record. This also prevents deleted-page content returning.
    const blankPage = editor.toJSON()
    blankPage.objects = []
    blankPage.background = '#fffafa'
    const blankPageData = JSON.stringify(blankPage)

    await saveDiaryPageToDB(newPage, blankPageData)

    if (user) {
      try {
        await saveDiaryPageToCloud(user.id, newPage, blankPageData)
      } catch (cloudError) {
        console.warn('New page created locally, but cloud sync failed:', cloudError)
      }
    }

    // Update the ref immediately so a second operation cannot reuse this number.
    pageCountRef.current = newPage
    setPageCount(newPage)
    setCurrentPage(newPage)
  } catch (error) {
    console.error('Could not create new page:', error)
    alert(`Could not create a new page: ${error?.message || error}`)
  } finally {
    isAddingPageRef.current = false
    setIsAddingPage(false)
  }
}


// DELETE CURRENT PAGE

const deleteCurrentPage = async () => {
  if (pageCountRef.current <= 1) {
    alert('Your diary must have at least one double-page spread.')
    return
  }

  const confirmed = window.confirm(
    `Delete double-page spread ${currentPageRef.current}? This cannot be undone.`
  )

  if (!confirmed) return

  const deletedPage = currentPageRef.current
  const oldCount = pageCountRef.current

  skipCurrentCleanupSave.current = true

  try {
    // Shift every following page backwards.
    for (let page = deletedPage; page < oldCount; page++) {
      const nextPage = page + 1

      let nextData = await getDiaryPageFromDB(nextPage)

      if (!nextData && user) {
        nextData = await getDiaryPageFromCloud(user.id, nextPage)
      }

      if (nextData) {
        await saveDiaryPageToDB(page, nextData)

        if (user) {
          await saveDiaryPageToCloud(user.id, page, nextData)
        }
      } else {
        await deleteDiaryPageFromDB(page)

        if (user) {
          await deleteDiaryPageFromCloud(user.id, page)
        }
      }
    }

    // Remove the old last page from both databases.
    await deleteDiaryPageFromDB(oldCount)

    if (user) {
      await deleteDiaryPageFromCloud(user.id, oldCount)
    }

    const newCount = oldCount - 1
    const destinationPage = Math.min(deletedPage, newCount)

    setPageCount(newCount)
    setCurrentPage(destinationPage)

  } catch (error) {
    console.error('Could not delete diary page:', error)
    alert('The page could not be deleted. Please try again.')
    skipCurrentCleanupSave.current = false
  }
}
    // EXPORT PNG

    const exportDiary = () => {
      const editor = fabricCanvas.current
      if (!editor) return

      const link = document.createElement('a')

      link.download = `dear-diary-page-${currentPage}.png`

      link.href = editor.toDataURL({
        format: 'png',
        multiplier: 3,
      })

      link.click()
    }

    // CHANGE FONT

    const changeFont = (font) => {
      setFontFamily(font)

      const editor = fabricCanvas.current
      const selected = editor?.getActiveObject()

      if (selected && selected.type === 'i-text') {
        selected.set('fontFamily', font)
        editor.requestRenderAll()
      }
    }

    // TEXT FORMATTING

    const updateSelectedText = (properties) => {
      const editor = fabricCanvas.current
      const selected = editor?.getActiveObject()

      if (selected && selected.type === 'i-text') {
        selected.set(properties)
        editor.requestRenderAll()
      }
    }

    const changeTextColor = (color) => {
      updateSelectedText({ fill: color })
    }

    const changeFontSize = (size) => {
      updateSelectedText({ fontSize: Number(size) })
    }

    const toggleBold = () => {
      const editor = fabricCanvas.current
      const selected = editor?.getActiveObject()

      if (selected && selected.type === 'i-text') {
        selected.set({
          fontWeight: selected.fontWeight === 'bold'
            ? 'normal'
            : 'bold'
        })

        editor.requestRenderAll()
      }
    }

    const toggleItalic = () => {
      const editor = fabricCanvas.current
      const selected = editor?.getActiveObject()

      if (selected && selected.type === 'i-text') {
        selected.set({
          fontStyle: selected.fontStyle === 'italic'
            ? 'normal'
            : 'italic'
        })

        editor.requestRenderAll()
      }
    }

    const toggleUnderline = () => {
      const editor = fabricCanvas.current
      const selected = editor?.getActiveObject()

      if (selected && selected.type === 'i-text') {
        selected.set({
          underline: !selected.underline
        })

        editor.requestRenderAll()
      }
    }

    const changeTextAlign = (alignment) => {
      updateSelectedText({
        textAlign: alignment
      })
    }

    // FILTER STICKERS

    const visibleStickers = libraryCategory === 'All'
      ? customStickers
      : customStickers.filter(
        (sticker) => sticker.category === libraryCategory
      )

    return (
      <main className="app app-enter">

        {!isOpen ? (

          /* WELCOME SCREEN */

          <section className="welcome">

            <div className="decorative-bow">୨୧</div>

            <div className="small-label">
              A LITTLE PLACE JUST FOR YOU
            </div>

            <h1>Dear Diary</h1>

            <p className="subtitle">
              Your thoughts, your memories, your little world.
            </p>

            <div className="diary-cover">

              <div className="cover-border">

                <span className="cover-bow">୨୧</span>

                <div className="cover-title">
                  Dear Diary
                </div>

                <div className="cover-subtitle">
                  a collection of little moments
                </div>

                <div className="cover-flower">
                  ✿
                </div>

              </div>

            </div>

            <div className="login">

<div className="auth-tabs">
  <button
    className={authMode === 'login' ? 'active' : ''}
    onClick={() => {
      setAuthMode('login')
      setAuthMessage('')
    }}
  >
    LOGIN
  </button>

  <button
    className={authMode === 'signup' ? 'active' : ''}
    onClick={() => {
      setAuthMode('signup')
      setAuthMessage('')
    }}
  >
    CREATE ACCOUNT
  </button>
</div>

<label>
  {authMode === 'login' ? 'YOUR PRIVATE DIARY' : 'CREATE YOUR ACCOUNT'}
</label>

{authMode === 'signup' && (
  <input
    type="text"
    placeholder="Choose a username..."
    value={username}
    onChange={(e) => setUsername(e.target.value)}
  />
)}

<input
  type="email"
  placeholder="Your email address..."
  value={email}
  onChange={(e) => setEmail(e.target.value)}
/>

<input
  type="password"
  placeholder="Enter your password..."
  value={password}
  onChange={(e) => setPassword(e.target.value)}
/>

{authMode === 'signup' && (
  <input
    type="password"
    placeholder="Confirm your password..."
    value={confirmPassword}
    onChange={(e) => setConfirmPassword(e.target.value)}
  />
)}

{authMessage && (
  <p className="auth-message">{authMessage}</p>
)}

<button
  onClick={handleAuth}
  disabled={authLoading}
>
  {authLoading
    ? 'Please wait...'
    : authMode === 'login'
      ? 'Open my diary ♡'
      : 'Create my account ♡'}
</button>

</div>

            <footer>
              MADE WITH LOVE, JUST FOR YOU
            </footer>

          </section>

      
          
) : !hasOpenedCover ? (

  <section className="cover-screen">

    <div className="cover-display">

      <button
        className="cover-settings-button"
        onClick={() => setIsCoverSettingsOpen(!isCoverSettingsOpen)}
        title="Personalize cover"
      >
        ⚙
      </button>

      <div
        className="custom-diary-cover"
        style={{
          backgroundColor: coverColor,
          color: coverTextColor,
        }}
      >
        <div className="custom-cover-border">

          <canvas
            ref={coverCanvasElement}
            width={336}
            height={440}
          />

          <div
            className="cover-title-overlay"
            style={{ fontFamily: coverFont }}
          >
           <h1 style={{ fontFamily: coverFont }}>{coverTitle}</h1>
            <p>{coverSubtitle}</p>
          </div>

        </div>
      </div>

      <button
        className="open-diary-button"
        onClick={() => setHasOpenedCover(true)}
      >
        Open My Diary
      </button>

    </div>

    {isCoverSettingsOpen && (
      <div className="cover-editor-tools">

        <button
          className="cover-settings-close"
          onClick={() => setIsCoverSettingsOpen(false)}
        >
          ×
        </button>

        <h2>Personalize Your Cover</h2>

        <label>DIARY TITLE</label>
        <input
          value={coverTitle}
          onChange={(e) => {
            setCoverTitle(e.target.value)
            localStorage.setItem('dear-diary-cover-title', e.target.value)
          }}
        />

        <label>SUBTITLE</label>
        <input
          value={coverSubtitle}
          onChange={(e) => {
            setCoverSubtitle(e.target.value)
            localStorage.setItem('dear-diary-cover-subtitle', e.target.value)
          }}
        />

        <label>COVER COLOR</label>
        <input
          type="color"
          value={coverColor}
          onChange={(e) => {
            setCoverColor(e.target.value)
            localStorage.setItem('dear-diary-cover-color', e.target.value)
          }}
        />

        <label>TEXT COLOR</label>
        <input
          type="color"
          value={coverTextColor}
          onChange={(e) => {
            setCoverTextColor(e.target.value)
            localStorage.setItem('dear-diary-cover-text', e.target.value)
          }}
        />

        <label>FONT</label>
        <select
          value={coverFont}
          onChange={(e) => {
            setCoverFont(e.target.value)
            localStorage.setItem('dear-diary-cover-font', e.target.value)
          }}
        >
          <option value="Anastasia Script">Anastasia Script</option>
          <option value="Cormorant Garamond">Cormorant Garamond</option>
          <option value="Playfair Display">Playfair Display</option>
          <option value="Georgia">Georgia</option>
        </select>

        <label>ADD A PHOTO</label>
        <input
          ref={coverImageInput}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const file = e.target.files?.[0]
            if (!file) return

            const reader = new FileReader()

            reader.onload = async () => {
              console.log('STICKER HANDLER STARTED')
              
              try {
                const image = await FabricImage.fromURL(reader.result)
                const editor = coverFabricCanvas.current

                if (!editor) return

                image.set({ left: 70, top: 80 })
                image.scaleToWidth(Math.min(150, image.width || 150))

                editor.add(image)
                editor.setActiveObject(image)
                editor.requestRenderAll()
              } catch (error) {
                console.error(error)
                alert('Could not add this photo.')
              }
            }

            reader.readAsDataURL(file)
            e.target.value = ''
          }}
        />

        <label>YOUR SAVED STICKERS</label>

        <div className="cover-sticker-library">
          {customStickers.map((sticker) => (
            <button
              key={sticker.id}
              type="button"
              onClick={() => addStickerToCover(sticker)}
              title={sticker.name}
            >
              <img src={sticker.src} alt={sticker.name} />
            </button>
          ))}
        </div>

      </div>
    )}

  </section>

) : (

  
          /* DIARY EDITOR */

          <section className="editor">

            <header className="editor-header">

              <div className="editor-brand">
                Dear Diary <span>୨୧</span>
              </div>

              <div className="header-actions">

                <button onClick={saveDiary}>
                  Save
                </button>

                <button onClick={exportDiary}>
                  Export PNG
                </button>
                <button onClick={deleteSelected}>
  Delete Selected
</button>

                <button onClick={() => setIsOpen(false)}>
                  Close
                </button>

              </div>

            </header>

            <div className="editor-workspace">

              {/* TOOL PANEL */}

              <aside className="tool-sidebar">

                <h3>MY LITTLE TOOLS ꫂ᭪݁</h3>

                <section className="binding-controls" aria-label="Notebook binding settings">
                  <h3>NOTEBOOK BINDING</h3>
                  <label htmlFor="binding-style">BINDING STYLE</label>
                  <select
                    id="binding-style"
                    value={bindingStyle}
                    onChange={(event) => setBindingStyle(event.target.value)}
                  >
                    <option value="none">No Binding</option>
                    <option value="pink">Pink Spiral</option>
                    <option value="white">White Spiral</option>
                    <option value="silver">Silver Spiral</option>
                    <option value="gold">Gold Spiral</option>
                    <option value="custom">Custom Color</option>
                  </select>

                  {bindingStyle === 'custom' && (
                    <>
                      <label htmlFor="binding-color">CUSTOM SPIRAL COLOR</label>
                      <input
                        id="binding-color"
                        type="color"
                        value={bindingColor}
                        onChange={(event) => setBindingColor(event.target.value)}
                      />
                    </>
                  )}

                  {bindingStyle !== 'none' && (
                    <>
                      <label htmlFor="binding-thickness">SPIRAL THICKNESS</label>
                      <input
                        id="binding-thickness"
                        type="range"
                        min="1"
                        max="8"
                        step="1"
                        value={bindingThickness}
                        onChange={(event) => setBindingThickness(Number(event.target.value))}
                      />
                      <label htmlFor="binding-spacing">RING SPACING</label>
                      <input
                        id="binding-spacing"
                        type="range"
                        min="12"
                        max="36"
                        step="1"
                        value={bindingSpacing}
                        onChange={(event) => setBindingSpacing(Number(event.target.value))}
                      />
                    </>
                  )}
                  <p className="binding-note">Your binding style is saved and used on every page.</p>
                </section>
                <div className="paper-design-controls">

  <h3>PAGE BACKGROUND</h3>

  <label>SELECT PAGE</label>

  <div>
    <button
      onClick={() => selectSide('left')}
      style={{
        background: activeSide === 'left' ? '#ffc0cb' : '#fff0f5'
      }}
    >
      Left Page
    </button>

    <button
      onClick={() => selectSide('right')}
      style={{
        background: activeSide === 'right' ? '#ffc0cb' : '#fff0f5'
      }}
    >
      Right Page
    </button>
  </div>

  <label>PAPER COLOR</label>

  <input
    type="color"
    value={paperColor}
    onChange={(e) =>
      applyPaperTemplate(paperTemplate, e.target.value)
    }
  />

  <div className="paper-color-presets">
    {[
      '#fffafa',
      '#fff0f5',
      '#ffc0cb',
      '#fce4ec',
      '#f7e8ff',
      '#eaf4f4',
      '#fff3e6',
      '#f5f0e8'
    ].map((color) => (
      <button
        key={color}
        onClick={() => applyPaperTemplate(paperTemplate, color)}
        style={{
          backgroundColor: color,
          width: '28px',
          height: '28px',
          borderRadius: '50%',
          border: '1px solid #e5b8c8',
          padding: 0
        }}
        title={color}
      />
    ))}
  </div>

  <label>PAPER STYLE</label>

  <select
    value={paperTemplate}
    onChange={(e) =>
      applyPaperTemplate(e.target.value, paperColor)
    }
  >
    <option value="plain">Plain</option>
    <option value="lined">Lined</option>
    <option value="grid">Grid</option>
    <option value="dotted">Dotted</option>
    <option value="margin">Margin</option>
  </select>

</div>

            
                 <div className="page-size-controls">

<h3>PAGE SIZE</h3>

<label>WIDTH</label>
<input
  type="number"
  min="200"
  max="1200"
  value={pageWidth}
  onChange={(e) => setPageWidth(Number(e.target.value))}
/>

<label>HEIGHT</label>
<input
  type="number"
  min="200"
  max="1200"
  value={pageHeight}
  onChange={(e) => setPageHeight(Number(e.target.value))}
/>

</div>

<button onClick={() => fileInput.current?.click()}>
♡ Add Photo
</button>

<input
ref={fileInput}
type="file"
accept="image/*"
hidden
onChange={uploadPhoto}
/>
                             <p style={{ color: '#ffb5c5' }}>
  {selectedImage ? 'IMAGE SELECTED' : 'NO IMAGE SELECTED'}
</p>

{selectedImage && (
                  <div className="image-crop-tools">
                    <h3>IMAGE SHAPES</h3>

                    <div className="crop-shape-grid">
                    <button onClick={() => openCropEditor('circle')}>Circle</button>
<button onClick={() => openCropEditor('square')}>Square</button>
<button onClick={() => openCropEditor('rectangle')}>Rectangle</button>
<button onClick={() => openCropEditor('triangle')}>Triangle</button>
<button onClick={() => openCropEditor('star')}>Star</button>
<button onClick={() => openCropEditor('heart')}>Heart</button>                    </div>
                  </div>
                )}

                

                <button onClick={addText}>
                  Add Text!
                </button>
                <h3>TEXT STYLE</h3>

<select
  value={fontFamily}
  onChange={(e) => changeFont(e.target.value)}
>
  <option value="Cormorant Garamond">Cormorant Garamond</option>
  <option value="Playfair Display">Playfair Display</option>
  <option value="Lora">Lora</option>
  <option value="Libre Baskerville">Libre Baskerville</option>
  <option value="Great Vibes">Great Vibes</option>
  <option value="Parisienne">Parisienne</option>
  <option value="Sacramento">Sacramento</option>
  <option value="Dancing Script">Dancing Script</option>
  <option value="Cinzel">Cinzel</option>
  <option value="Georgia">Georgia</option>
  <option value="Arial">Arial</option>
  <option value="Anastasia Script">Anastasia Script</option>
</select>

<div className="text-controls">

  <label>FONT COLOR</label>

  <input
    type="color"
    defaultValue="#ffb5c5"
    onChange={(e) => changeTextColor(e.target.value)}
  />

  <label>FONT SIZE</label>

  <input
    type="range"
    min="12"
    max="100"
    defaultValue="32"
    onChange={(e) => changeFontSize(e.target.value)}
  />

  <div className="text-format-buttons">
    <button onClick={toggleBold}><b>B</b></button>
    <button onClick={toggleItalic}><i>I</i></button>
    <button onClick={toggleUnderline}><u>U</u></button>
  </div>

  <label>TEXT ALIGNMENT</label>

  <div className="text-format-buttons">
    <button onClick={() => changeTextAlign('left')}>☰</button>
    <button onClick={() => changeTextAlign('center')}>≡</button>
    <button onClick={() => changeTextAlign('right')}>☷</button>
  </div>

</div>

                <h3>STICKERS</h3>

                <div className="sticker-grid">

                  {[
                    '୨୧',
                    '♡',
                    '✿',
                    '☆',
                    '☁',
                    '❀',
                    '♥',
                    '✧'
                  ].map((symbol, index) => (

                    <button
                      key={index}
                      className="sticker-button"
                      onClick={() => addSticker(symbol)}
                    >
                      {symbol}
                    </button>

                  ))}

                </div>

                <div className="tool-divider" />
                <h3>WASHI TAPE</h3>

<div className="washi-tape-grid">
  {[
    { color: '#ffc0cb', pattern: 'pink' },
    { color: '#e8c4d8', pattern: 'rose' },
    { color: '#d8c9f0', pattern: 'lavender' },
    { color: '#c5e3df', pattern: 'mint' },
    { color: '#f5dfb5', pattern: 'cream' },
    { color: '#f4b8b8', pattern: 'peach' },
  ].map((tape, index) => (
    <button
      key={index}
      className="washi-tape-button"
      style={{ backgroundColor: tape.color }}
      onClick={() => addWashiTape(tape.color, tape.pattern)}
      title="Add Washi Tape"
    />
  ))}
</div>
                <h3>MY STICKER LIBRARY</h3>
                <div className="sticker-upload-box">

<label htmlFor="sticker-category">
  STICKER CATEGORY
</label>

<select
  id="sticker-category"
  value={stickerCategory}
  onChange={(e) => setStickerCategory(e.target.value)}
>
  <option value="Coquette">Coquette</option>
  <option value="Bows">Bows</option>
  <option value="Flowers">Flowers</option>
  <option value="Hearts">Hearts</option>
  <option value="Vintage">Vintage</option>
  <option value="Aesthetic">Aesthetic</option>
</select>

<button
  onClick={() => stickerInput.current?.click()}
>
  ♡ Upload Sticker
</button>

<input
  ref={stickerInput}
  type="file"
  accept="image/png,image/jpeg,image/webp"
  hidden
  onChange={uploadSticker}
/>

</div>
                <select
                  className="library-category-select"
                  value={libraryCategory}
                  onChange={(e) => setLibraryCategory(e.target.value)}
                >
                  <option value="All">All stickers</option>
                  <option value="Coquette">Coquette</option>
                  <option value="Bows">Bows</option>
                  <option value="Flowers">Flowers</option>
                  <option value="Hearts">Hearts</option>
                  <option value="Vintage">Vintage</option>
                  <option value="Aesthetic">Aesthetic</option>
                </select>

                {visibleStickers.length === 0 ? (

                  <p className="empty-sticker-library">
                    Your collection is empty. Upload your first sticker!
                  </p>

                ) : (

                  <div className="custom-sticker-grid">

                    {visibleStickers.map((sticker) => (

                      <div
                        className="custom-sticker-item"
                        key={sticker.id}
                      >

                        <button
                          className="custom-sticker-add"
                          title={`Add ${sticker.name} to your page`}
                          onClick={() => addLibrarySticker(sticker)}
                        >
                          <img
                            src={sticker.src}
                            alt={sticker.name}
                          />
                        </button>

                        <button
                          className="custom-sticker-delete"
                          title="Remove from library"
                          onClick={(event) =>
                            removeLibrarySticker(event, sticker.id)
                          }
                        >
                          ×
                        </button>

                      </div>

                    ))}

                  </div>

                )}

                <div className="tool-divider" />

                
                
                <div className="tool-divider" />

                <h3>PLANNER TEMPLATES</h3>

                <label>CHOOSE A TEMPLATE</label>

                <select
                  value={plannerType}
                  onChange={(e) => setPlannerType(e.target.value)}
                >
                  <option value="todo">To-Do List</option>
                  <option value="water">Water Tracker</option>
                  <option value="habit">Habit Tracker</option>
                  <option value="mood">Mood Tracker</option>
                  <option value="goals">Goals</option>
                  <option value="calendar">Monthly Calendar</option>
                </select>

                <button onClick={() => addPlanner()}>
                  Add Planner to {activeSide === 'left' ? 'Left' : 'Right'} Page
                </button>

                <p className="canvas-hint">
                  Planner templates are added only to the selected page.
                  You can edit the text and interact with the checkboxes.
                </p>

              </aside>

              {/* NOTEBOOK CANVAS */}

              <div className="canvas-area">
              <div className="undo-redo-controls">
  <button onClick={undo} disabled={!canUndo}>
    ↶ Undo
  </button>

  <button onClick={redo} disabled={!canRedo}>
    ↷ Redo
  </button>
</div>

              <div
  className="book-container page-turn-animation"
  key={currentPage}
  style={{
    width: `${pageWidth * 2}px`,
    height: `${pageHeight}px`,
  }}
>
                  <canvas ref={canvasElement} />
                  {flipImage && isFlipReady && (
  <img
    src={flipImage}
    className={`page-flip-sheet ${flipDirection}`}
    alt=""
    onAnimationEnd={() => {
      setIsPageFlipping(false)
      setIsFlipReady(false)
      setFlipImage(null)
    }}
  />
)}
                  <div
                    className={`book-gutter ${bindingStyle === 'none' ? 'no-binding' : 'has-spiral'}`}
                    style={{
                      '--binding-color': bindingStyle === 'pink'
                        ? '#e99ab4'
                        : bindingStyle === 'white'
                          ? '#ffffff'
                          : bindingStyle === 'silver'
                            ? '#b9bec7'
                            : bindingStyle === 'gold'
                              ? '#c9a45c'
                              : bindingColor,
                      '--binding-thickness': `${bindingThickness}px`,
                      '--binding-spacing': `${bindingSpacing}px`,
                    }}
                    aria-hidden="true"
                  >
                    {bindingStyle !== 'none' && (
                      <span className="spiral-rings">
                        {Array.from(
                          { length: Math.max(8, Math.ceil(pageHeight / bindingSpacing) + 1) },
                          (_, index) => <span className="spiral-ring" key={index} />
                        )}
                      </span>
                    )}
                  </div>
                </div>

                <div className="canvas-hint">
                  Select an object to move, resize, rotate or edit it.
                  Your diary saves each spread separately.
                </div>

                {/* PAGE NAVIGATION */}

                
<div className="page-navigation">

  <button
    onClick={() => goToPage(currentPage - 1)}
    disabled={currentPage <= 1}
  >
    Previous
  </button>

  <span>
    Pages {currentPage * 2 - 1} – {currentPage * 2}
  </span>

  <button
    onClick={() => goToPage(currentPage + 1)}
    disabled={currentPage >= pageCount}
  >
    Next
  </button>

  <button onClick={addNewPage} disabled={isAddingPage}>
    {isAddingPage ? 'Adding...' : '+ New Page'}
  </button>

  <button onClick={deleteCurrentPage}>
    Delete Page
  </button>

  <button
    onClick={uploadExistingPages}
    disabled={!user}
  >
    Upload to Cloud
  </button>

  <button
    onClick={uploadExistingStickers}
    disabled={!user}
  >
    Upload Stickers
  </button>

</div>
```

                {/* PAGE OVERVIEW */}

                <div className="page-overview">



                </div>

              </div>

            </div>

          </section>

        )}
{cropEditor && (
  <div className="crop-modal-overlay">
    <div className="crop-modal">

      <h2>Adjust Your Photo</h2>

      <p>Move and zoom your photo to choose the perfect area.</p>

      <div className={`crop-preview crop-${cropEditor.shape}`}>
        <img
          src={cropEditor.image.getSrc()}
          alt="Crop preview"
          draggable="false"
          style={{
            transform: `translate(${cropPosition.x}px, ${cropPosition.y}px) scale(${cropZoom})`,
          }}
        />
      </div>

      <label>ZOOM</label>

      <input
        type="range"
        min="0.3"
        max="3"
        step="0.05"
        value={cropZoom}
        onChange={(e) => setCropZoom(Number(e.target.value))}
      />

      <div className="crop-modal-buttons">
        <button onClick={() => setCropEditor(null)}>
          Cancel
        </button>

        <button
          onClick={() => {
            setCropZoom(0.6)
            setCropPosition({ x: 0, y: 0 })
          }}
        >
          Reset
        </button>

        <button onClick={confirmCrop}>
  Apply Crop
</button>
      </div>

    </div>
  </div>
)}
</main>
  )
}

export default App 