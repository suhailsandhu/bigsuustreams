import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { isSamsungSmartTv, isSmartTv, getTvHlsConfig, TV_KEYS } from '../utils/tvDetector.ts';
import Hls from 'hls.js';
import { 
  Play, Pause, Volume2, VolumeX, Maximize2, Minimize2, 
  RefreshCw, AlertCircle,
  Settings, Check, Tv, Info
} from 'lucide-react';
import type { Stream } from '../types/stream.ts';

interface CourtsidePlayerProps {
  stream: Stream;
  selectedQuality: string;
  onQualityChange: (quality: string) => void;
  onToggleTeslaMode?: () => void;
}

// Dedicated 1080p NBA Highlights YouTube Player
const NbaYoutubePlayer: React.FC<{ videoId: string; title: string }> = ({ videoId, title }) => {
  const iframeRef = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    // Send postMessage commands to enforce 1080p playback quality
    const enforce1080p = () => {
      try {
        if (iframeRef.current?.contentWindow) {
          iframeRef.current.contentWindow.postMessage(
            JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: ['hd1080'] }),
            '*'
          );
          iframeRef.current.contentWindow.postMessage(
            JSON.stringify({ event: 'command', func: 'setPlaybackQualityRange', args: ['hd1080'] }),
            '*'
          );
          iframeRef.current.contentWindow.postMessage(
            JSON.stringify({ event: 'command', func: 'setSuggestedQuality', args: ['hd1080'] }),
            '*'
          );
        }
      } catch {
        // cross-origin safe
      }
    };

    const t1 = setTimeout(enforce1080p, 400);
    const t2 = setTimeout(enforce1080p, 1200);
    const t3 = setTimeout(enforce1080p, 2500);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [videoId]);

  return (
    <div className="relative w-full aspect-video bg-black rounded-2xl overflow-hidden shadow-xl border border-gray-200 select-none">
      <iframe
        ref={iframeRef}
        src={`https://www.youtube-nocookie.com/embed/${videoId}?autoplay=1&modestbranding=1&rel=0&playsinline=1&vq=hd1080&hd=1&enablejsapi=1`}
        title={title}
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
        allowFullScreen
        className="w-full h-full border-0"
        onLoad={() => {
          try {
            iframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ event: 'command', func: 'setPlaybackQuality', args: ['hd1080'] }),
              '*'
            );
          } catch {}
        }}
      />
      <div className="absolute top-3 left-3 pointer-events-none z-10 flex items-center space-x-2 bg-black/80 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
        <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
        <span className="text-[11px] font-black text-white uppercase tracking-wider">
          Official NBA Highlights • 1080p HD
        </span>
      </div>
    </div>
  );
};

export const CourtsidePlayer: React.FC<CourtsidePlayerProps> = ({
  stream,
  selectedQuality,
  onQualityChange,
  onToggleTeslaMode: _onToggleTeslaMode
}) => {
  if (stream.youtubeVideoId) {
    const isNfl = stream.league === 'NFL' || stream.category === 'football' || stream.name.toLowerCase().includes('nfl');

    if (isNfl) {
      const ytUrl = `https://www.youtube.com/watch?v=${stream.youtubeVideoId}`;
      const thumbUrl = `https://img.youtube.com/vi/${stream.youtubeVideoId}/maxresdefault.jpg`;

      return (
        <a
          href={ytUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="relative w-full aspect-video bg-neutral-950 rounded-2xl overflow-hidden shadow-2xl border border-gray-800 select-none flex flex-col justify-between p-4 sm:p-6 group cursor-pointer"
        >
          {/* Background Video Poster with subtle dark overlay */}
          <div className="absolute inset-0 z-0">
            <img
              src={thumbUrl}
              alt={stream.name}
              className="w-full h-full object-cover opacity-60 group-hover:opacity-75 group-hover:scale-105 transition-all duration-500"
              onError={(e) => {
                (e.target as any).src = `https://img.youtube.com/vi/${stream.youtubeVideoId}/hqdefault.jpg`;
              }}
            />
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/30 to-black/50" />
          </div>

          {/* Top Header Badges */}
          <div className="relative z-10 flex items-center justify-between w-full">
            <div className="flex items-center space-x-2 bg-black/80 backdrop-blur-md px-3 py-1.5 rounded-full border border-white/10">
              <span className="w-2 h-2 rounded-full bg-red-600 animate-pulse" />
              <span className="text-[11px] font-black text-white uppercase tracking-wider">
                Official NFL Highlights
              </span>
            </div>
            <span className="text-[10px] font-extrabold text-white/80 bg-black/60 px-2.5 py-1 rounded-full uppercase tracking-widest backdrop-blur-md border border-white/10">
              HD 60fps
            </span>
          </div>

          {/* Center Play Button Only */}
          <div className="relative z-10 flex flex-col items-center justify-center my-auto">
            <div className="relative inline-flex items-center justify-center w-20 h-20 sm:w-24 sm:h-24 rounded-full bg-red-600 group-hover:bg-red-500 text-white shadow-2xl transition-all duration-300 group-hover:scale-110 active:scale-95">
              <Play className="w-9 h-9 sm:w-10 sm:h-10 fill-current ml-1 text-white" />
              <span className="absolute -inset-1.5 rounded-full bg-red-600/40 animate-ping -z-10 pointer-events-none" />
            </div>
          </div>

          {/* Bottom Title Bar */}
          <div className="relative z-10">
            <h3 className="text-xs sm:text-sm font-black text-white line-clamp-1 drop-shadow-md">
              {stream.name}
            </h3>
          </div>
        </a>
      );
    }

    return <NbaYoutubePlayer videoId={stream.youtubeVideoId} title={stream.name} />;
  }

  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const hlsRef = useRef<Hls | null>(null);
  const retryCountRef = useRef<number>(0);
  const watchdogTimerRef = useRef<any>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const isPlayingRef = useRef(false);
  const hasStartedPlayingRef = useRef(false);
  // Autoplay with sound on automatically for everyone
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [showControls, setShowControls] = useState(false);
  const controlsTimeoutRef = useRef<any>(null);
  const isTv = useMemo(() => isSmartTv(), []);
  const isSamsung = useMemo(() => isSamsungSmartTv(), []);
  const [tvAutoplayBlocked, setTvAutoplayBlocked] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false); // Default OFF for everybody
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const [settingsSubmenu, setSettingsSubmenu] = useState<'main' | 'quality' | 'captions'>('main');

  // Sync captions on/off with HLS and native video text tracks
  useEffect(() => {
    if (hlsRef.current) {
      if (captionsEnabled) {
        if (hlsRef.current.subtitleTracks && hlsRef.current.subtitleTracks.length > 0) {
          hlsRef.current.subtitleTrack = 0;
        }
      } else {
        hlsRef.current.subtitleTrack = -1;
      }
    }
    const video = videoRef.current;
    if (video && video.textTracks) {
      for (let i = 0; i < video.textTracks.length; i++) {
        video.textTracks[i].mode = captionsEnabled ? 'showing' : 'disabled';
      }
    }
  }, [captionsEnabled]);

  // Automatic Picture-in-Picture on swipe-out / app switch for iPhone & Mobile
  useEffect(() => {
    const video = videoRef.current;
    if (video) {
      // Configure hardware-level iOS PiP flags
      try {
        video.playsInline = true;
        // @ts-ignore
        video.webkitPlaysInline = true;
        // @ts-ignore
        video.autoPictureInPicture = true;
        video.disablePictureInPicture = false;
        video.setAttribute('playsinline', 'true');
        video.setAttribute('webkit-playsinline', 'true');
        video.setAttribute('autopictureinpicture', 'true');
      } catch {}
    }

    const triggerPiP = () => {
      const v = videoRef.current;
      if (!v) return;

      // Only enter PiP if the user was actively watching or stream is playing
      if (isPlayingRef.current || !v.paused) {
        // 1. Apple WebKit iOS Picture-in-Picture (Safari on iPhone & iPad)
        if ((v as any).webkitSetPresentationMode && (v as any).webkitSupportsPresentationMode?.('picture-in-picture')) {
          try {
            if ((v as any).webkitPresentationMode !== 'picture-in-picture') {
              (v as any).webkitSetPresentationMode('picture-in-picture');
            }
          } catch (e) {
            console.warn('[iOS PiP] PresentationMode error:', e);
          }
        } 
        // 2. W3C Standard Picture-in-Picture API (Chrome, Desktop Safari, Android)
        else if (document.pictureInPictureEnabled && !document.pictureInPictureElement) {
          try {
            v.requestPictureInPicture().catch(() => {});
          } catch {}
        }
      }
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        triggerPiP();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pagehide', triggerPiP);
    window.addEventListener('blur', triggerPiP);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pagehide', triggerPiP);
      window.removeEventListener('blur', triggerPiP);
    };
  }, []);

  // Available qualities: 720p, 1080p, and 2160p (540p removed per user request)
  const availableQualities = React.useMemo(() => {
    const raw = stream.sources?.map((s) => s.quality) || [];
    const normalized = raw
      .map((q) => {
        const lower = q.toLowerCase();
        if (lower.includes('4k') || lower.includes('2160')) return '2160p';
        if (lower.includes('1080') || lower.includes('fhd')) return '1080p';
        if (lower.includes('720') || lower.includes('hd')) return '720p';
        return q;
      })
      .filter((q) => !q.includes('540') && (q === '720p' || q === '1080p' || q === '2160p'));
    const unique = Array.from(new Set(normalized));
    if (unique.length > 0) {
      const order = ['720p', '1080p', '2160p'];
      return order.filter((o) => unique.includes(o));
    }
    return ['720p', '1080p'];
  }, [stream.sources]);

  // Autohide controls on inactivity
  const handleMouseMove = () => {
    if (isLoading) return;
    setShowControls(true);
    if (controlsTimeoutRef.current) clearTimeout(controlsTimeoutRef.current);
    controlsTimeoutRef.current = setTimeout(() => {
      if (isPlaying) {
        setShowControls(false);
      }
    }, 3000);
  };

  const loadHlsStream = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;

    setIsLoading(true);
    setIsBuffering(false);
    hasStartedPlayingRef.current = false;
    setHasError(false);
    setErrorMessage('');
    setShowControls(false);

    // Clear watchdog timer
    if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);

    // Watchdog: Allow up to 35s for cold stream resolution & initial buffer before alerting
    watchdogTimerRef.current = setTimeout(() => {
      if (video.paused && video.readyState === 0) {
        console.warn('Playback watchdog timeout fired for', stream.stream_key, selectedQuality);
        setIsLoading(false);
        setHasError(true);
        setErrorMessage('Stream feed is connecting. Tap Retry Feed to reconnect.');
      } else {
        setIsLoading(false);
      }
    }, 35000);

    // Destroy existing Hls instance
    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    // Load direct HLS stream via protected backend proxy route (dynamically routes NFL vs NBA)
    const token = localStorage.getItem('bigsuu_auth_token') || sessionStorage.getItem('bigsuu_auth_token') || '';
    const tokenParam = token ? `?t=${encodeURIComponent(token)}` : '';
    const sportPrefix = (stream.category === 'football' || stream.league === 'NFL') ? 'football' : 'basketball';
    const targetUrl = `/api/${sportPrefix}/hls/${stream.stream_key}/${selectedQuality}.m3u8${tokenParam}`;

    // Helper to clear all loading / buffering overlays once media starts
    const markStarted = () => {
      setIsLoading(false);
      setIsBuffering(false);
      hasStartedPlayingRef.current = true;
      if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
    };

    // 1. Check if Hls.js is supported
    if (Hls.isSupported()) {
      const tvConfig = getTvHlsConfig(isTv);
      let mediaErrorRecoveries = 0;
      let lastStallNudgeAt = 0;

      const hls = new Hls({
        enableWorker: tvConfig.enableWorker,
        lowLatencyMode: false, // Strict: never vary playback rate, keeps audio and video strictly in sync
        startFragPrefetch: true, // Download initial video chunk immediately for instant playback
        backBufferLength: tvConfig.backBufferLength,
        maxBufferLength: tvConfig.maxBufferLength,
        maxMaxBufferLength: tvConfig.maxMaxBufferLength,
        maxBufferSize: tvConfig.maxBufferSize,
        liveSyncDurationCount: tvConfig.liveSyncDurationCount,
        liveMaxLatencyDurationCount: tvConfig.liveMaxLatencyDurationCount,
        liveDurationInfinity: true,
        maxAudioFramesDrift: 2, // Tolerates minor live TS A/V PTS jitter without micro-stutters
        forceKeyFrameOnDiscontinuity: true,
        stretchShortVideoTrack: false,
        progressive: false, // Demux full frames before MSE append to guarantee perfect PTS timestamp alignment
        nudgeOffset: tvConfig.nudgeOffset,
        nudgeMaxRetry: tvConfig.nudgeMaxRetry,
        maxBufferHole: 0.5, // Smoothly jump small PTS gaps in live sports feeds
        highBufferWatchdogPeriod: 2,
        fragLoadingRetryDelay: 800,
        fragLoadingMaxRetryTimeout: 16000,
        manifestLoadingRetryDelay: 800,
        manifestLoadingMaxRetryTimeout: 12000,
        levelLoadingRetryDelay: 800,
        levelLoadingMaxRetryTimeout: 12000,
        fragLoadingMaxRetry: tvConfig.fragLoadingMaxRetry,
        manifestLoadingMaxRetry: tvConfig.manifestLoadingMaxRetry,
        levelLoadingMaxRetry: 6,
        fragLoadingTimeOut: tvConfig.fragLoadingTimeOut,
        manifestLoadingTimeOut: tvConfig.manifestLoadingTimeOut,
        xhrSetup: (xhr) => {
          if (token) {
            xhr.setRequestHeader('Authorization', `Bearer ${token}`);
          }
        }
      });

      hlsRef.current = hls;
      hls.loadSource(targetUrl);
      hls.attachMedia(video);

      hls.on(Hls.Events.MANIFEST_PARSED, () => {
        markStarted();

        video.play().then(() => {
          setIsPlaying(true);
          setTvAutoplayBlocked(false);
          retryCountRef.current = 0;
        }).catch(() => {
          video.muted = true;
          setIsMuted(true);
          video.play().then(() => {
            setIsPlaying(true);
            setTvAutoplayBlocked(false);
            retryCountRef.current = 0;
          }).catch(() => {
            setIsPlaying(false);
            if (isTv) {
              setTvAutoplayBlocked(true);
            }
          });
        });
      });

      hls.on(Hls.Events.FRAG_LOADED, () => {
        markStarted();
        retryCountRef.current = 0;
        mediaErrorRecoveries = 0;
      });

      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (!data.fatal) {
          // Proactively recover from non-fatal buffer stalls so playback doesn't freeze
          if (data.details === Hls.ErrorDetails.BUFFER_STALLED_ERROR && !video.paused) {
            const now = Date.now();
            if (now - lastStallNudgeAt > 3000) {
              lastStallNudgeAt = now;
              const buffered = video.buffered;
              for (let i = 0; i < buffered.length; i++) {
                if (buffered.start(i) > video.currentTime + 0.05) {
                  video.currentTime = buffered.start(i) + 0.05;
                  return;
                }
              }
              hls.startLoad();
            }
          }
          return;
        }

        console.warn('HLS.js fatal event error:', data.type, data.details);
        const maxSoftRetries = isTv ? 3 : 5;
        if (retryCountRef.current < maxSoftRetries) {
          retryCountRef.current += 1;
          const delay = Math.min(retryCountRef.current * 1000, 4000);
          setTimeout(() => {
            if (!hlsRef.current) return;
            if (data.type === Hls.ErrorTypes.NETWORK_ERROR) {
              hls.startLoad();
            } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR) {
              mediaErrorRecoveries += 1;
              if (mediaErrorRecoveries >= 2) {
                hls.swapAudioCodec();
              }
              hls.recoverMediaError();
            } else {
              hls.loadSource(targetUrl);
              hls.startLoad();
            }
          }, delay);
        } else if (isTv && video.canPlayType('application/vnd.apple.mpegurl')) {
          // Samsung Tizen Hardware Fallback: switch to Native AVPlayer pipeline
          console.log('[CourtsidePlayer] Smart TV hardware failover to native HLS...');
          hls.destroy();
          hlsRef.current = null;
          video.src = targetUrl;
          video.load();
          video.play().then(() => {
            setIsPlaying(true);
            setIsLoading(false);
            setTvAutoplayBlocked(false);
          }).catch(() => {
            video.muted = true;
            setIsMuted(true);
            video.play().catch(() => {
              setTvAutoplayBlocked(true);
            });
          });
        } else {
          if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);

          if (retryCountRef.current < 8) {
            retryCountRef.current += 1;
            const reloadDelay = Math.min((retryCountRef.current - maxSoftRetries + 1) * 1500, 4000);
            console.log('[CourtsidePlayer] Reloading stream source in', reloadDelay, 'ms...');
            setTimeout(() => {
              if (!hlsRef.current) return;
              hls.loadSource(targetUrl);
              hls.startLoad();
            }, reloadDelay);
            return;
          }

          hls.destroy();
          hlsRef.current = null;
          setIsLoading(false);
          setHasError(true);
          setErrorMessage('Coverage is preparing or reconnecting. Tap Retry Feed.');
        }
      });
    } 
    // 2. Native HLS support (Safari on iPhone / iPad / Mac)
    else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = targetUrl;

      const markReady = () => {
        setIsLoading(false);
        setIsBuffering(false);
        hasStartedPlayingRef.current = true;
        if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
      };

      video.addEventListener('loadedmetadata', markReady, { once: true });
      video.addEventListener('loadeddata', markReady, { once: true });
      video.addEventListener('canplay', markReady, { once: true });
      video.addEventListener('playing', () => {
        markReady();
        setIsPlaying(true);
      });
      video.addEventListener('pause', () => setIsPlaying(false));

      video.play().then(() => {
        setIsPlaying(true);
        markReady();
      }).catch(() => {
        video.muted = true;
        setIsMuted(true);
        video.play().then(() => {
          setIsPlaying(true);
          markReady();
        }).catch(() => {
          markReady();
          setIsPlaying(false);
        });
      });

      video.addEventListener('error', () => {
        if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
        setHasError(true);
        setErrorMessage('Coverage is preparing or reconnecting. Retrying automatically...');
        setIsLoading(false);
        setIsBuffering(false);
      });
    } else {
      if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
      setHasError(true);
      setErrorMessage('Your browser does not support HLS video playback.');
      setIsLoading(false);
      setIsBuffering(false);
    }
  }, [onQualityChange, selectedQuality, stream.stream_key]);

  useEffect(() => {
    loadHlsStream();
    return () => {
      if (watchdogTimerRef.current) clearTimeout(watchdogTimerRef.current);
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [loadHlsStream]);

  // Auto-recovery: automatically retry connecting every 10 seconds during coverage preparation or interruptions
  useEffect(() => {
    if (!hasError) return;
    const autoRetryTimer = setTimeout(() => {
      console.log('[CourtsidePlayer] Auto-reconnecting to stream feed...');
      retryCountRef.current = 0;
      loadHlsStream();
    }, 10000);
    return () => clearTimeout(autoRetryTimer);
  }, [hasError, loadHlsStream]);

  // Video event listeners
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const onPlay = () => {
      setIsPlaying(true);
      setIsLoading(false);
      setIsBuffering(false);
      hasStartedPlayingRef.current = true;
    };
    const onPause = () => {
      setIsPlaying(false);
      setIsBuffering(false);
    };
    const onWaiting = () => {
      // If stream has already started playing, show subtle buffer indicator without covering video
      if (hasStartedPlayingRef.current) {
        setIsBuffering(true);
      } else {
        setIsLoading(true);
      }
    };
    const onPlaying = () => {
      setIsLoading(false);
      setIsBuffering(false);
      hasStartedPlayingRef.current = true;
    };

    // Lock playback rate strictly to 1.0 to prevent audio time-stretching / A/V desync
    const onRateChange = () => {
      if (video.playbackRate !== 1.0) {
        video.playbackRate = 1.0;
      }
    };

    const onWebkitBegin = () => setIsFullscreen(true);
    const onWebkitEnd = () => setIsFullscreen(false);

    video.addEventListener('play', onPlay);
    video.addEventListener('pause', onPause);
    video.addEventListener('waiting', onWaiting);
    video.addEventListener('playing', onPlaying);
    video.addEventListener('ratechange', onRateChange);
    video.addEventListener('webkitbeginfullscreen', onWebkitBegin);
    video.addEventListener('webkitendfullscreen', onWebkitEnd);

    const onFullscreenChange = () => {
      const doc = document as any;
      const isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement);
      setIsFullscreen(isFs);
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    document.addEventListener('webkitfullscreenchange', onFullscreenChange);

    return () => {
      video.removeEventListener('play', onPlay);
      video.removeEventListener('pause', onPause);
      video.removeEventListener('waiting', onWaiting);
      video.removeEventListener('playing', onPlaying);
      video.removeEventListener('ratechange', onRateChange);
      video.removeEventListener('webkitbeginfullscreen', onWebkitBegin);
      video.removeEventListener('webkitendfullscreen', onWebkitEnd);
      document.removeEventListener('fullscreenchange', onFullscreenChange);
      document.removeEventListener('webkitfullscreenchange', onFullscreenChange);
    };
  }, []);

  const handleTvStartPlayback = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    setIsMuted(false);
    video.play().then(() => {
      setIsPlaying(true);
      setTvAutoplayBlocked(false);
    }).catch(() => {
      video.muted = true;
      setIsMuted(true);
      video.play().then(() => {
        setIsPlaying(true);
        setTvAutoplayBlocked(false);
      });
    });
  }, []);

  const togglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      video.play().then(() => {
        setIsPlaying(true);
        setTvAutoplayBlocked(false);
      }).catch(console.error);
    } else {
      video.pause();
      setIsPlaying(false);
    }
  }, []);

  // Samsung Smart TV Remote Control navigation & playback controls
  useEffect(() => {
    const handleRemoteKey = (e: KeyboardEvent) => {
      const code = e.keyCode || e.which;

      // 1. Enter / OK button on Samsung Remote
      if (code === TV_KEYS.ENTER || code === TV_KEYS.SPACE) {
        if (!isPlaying || tvAutoplayBlocked) {
          e.preventDefault();
          handleTvStartPlayback();
        } else {
          togglePlay();
        }
      }

      // 2. Play button on Remote
      else if (code === TV_KEYS.PLAY) {
        e.preventDefault();
        videoRef.current?.play().then(() => {
          setIsPlaying(true);
          setTvAutoplayBlocked(false);
        }).catch(console.error);
      }

      // 3. Pause button on Remote
      else if (code === TV_KEYS.PAUSE || code === TV_KEYS.STOP) {
        e.preventDefault();
        videoRef.current?.pause();
        setIsPlaying(false);
      }

      // 4. Play/Pause toggle button on Remote
      else if (code === TV_KEYS.PLAY_PAUSE) {
        e.preventDefault();
        togglePlay();
      }

      // 5. Tizen Return / Back button (keyCode 10009)
      else if (code === TV_KEYS.RETURN) {
        const doc = document as any;
        const isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement);
        if (isFs) {
          e.preventDefault();
          if (document.exitFullscreen) document.exitFullscreen().catch(() => {});
          else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
          setIsFullscreen(false);
        }
      }

      // 6. Mute key on TV remote
      else if (code === TV_KEYS.MUTE) {
        toggleMute();
      }
    };

    window.addEventListener('keydown', handleRemoteKey);
    return () => window.removeEventListener('keydown', handleRemoteKey);
  }, [isPlaying, tvAutoplayBlocked, handleTvStartPlayback, togglePlay]);

  const toggleMute = () => {
    const video = videoRef.current;
    if (!video) return;
    video.muted = !video.muted;
    setIsMuted(video.muted);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const video = videoRef.current;
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (video) {
      video.volume = val;
      video.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const toggleFullscreen = () => {
    const video = videoRef.current;
    const container = containerRef.current;

    const webkitVideo = video as any;
    if (webkitVideo && typeof webkitVideo.webkitEnterFullscreen === 'function') {
      try {
        if (webkitVideo.webkitDisplayingFullscreen) {
          if (typeof webkitVideo.webkitExitFullscreen === 'function') {
            webkitVideo.webkitExitFullscreen();
          }
          setIsFullscreen(false);
        } else {
          webkitVideo.webkitEnterFullscreen();
          setIsFullscreen(true);
        }
        return;
      } catch (err) {
        console.warn('WebKit fullscreen error:', err);
      }
    }

    const doc = document as any;
    const isFs = !!(doc.fullscreenElement || doc.webkitFullscreenElement || doc.mozFullScreenElement || doc.msFullscreenElement);

    if (!isFs) {
      if (container?.requestFullscreen) {
        container.requestFullscreen().then(() => setIsFullscreen(true)).catch(console.error);
      } else if ((container as any)?.webkitRequestFullscreen) {
        (container as any).webkitRequestFullscreen();
        setIsFullscreen(true);
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(console.error);
      } else if (doc.webkitExitFullscreen) {
        doc.webkitExitFullscreen();
        setIsFullscreen(false);
      }
    }
  };

  return (
    <div className="w-full flex flex-col space-y-2.5">
      {/* Top Header Status */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-0.5">
        <div />
        <div className="flex items-center justify-center space-x-1.5 text-center text-[11px] sm:text-xs italic text-gray-400 dark:text-neutral-500">
          <Info className="w-3 h-3 shrink-0" />
          <span>Note: Allow the stream to load. May take up to 30 seconds.</span>
        </div>
        <div className="flex items-center justify-end space-x-1.5">
          {isSamsung && (
            <div className="flex items-center space-x-1 bg-amber-50 border border-amber-200/80 px-2 py-0.5 rounded-full">
              <Tv className="w-3 h-3 text-amber-600" />
              <span className="text-[10px] font-bold text-amber-700">Samsung TV Ready</span>
            </div>
          )}
          {stream.is_live ? (
            <div className="flex items-center space-x-1.5 bg-red-50 border border-red-200/80 px-2.5 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-red-600 animate-pulse"></span>
              <span className="text-[10px] font-semibold tracking-wider text-red-600 uppercase">LIVE</span>
            </div>
          ) : (
            <div className="flex items-center space-x-1.5 bg-gray-100 border border-gray-200 px-2.5 py-0.5 rounded-full">
              <span className="w-1.5 h-1.5 rounded-full bg-gray-500"></span>
              <span className="text-[10px] font-semibold tracking-wider text-gray-500 uppercase">SCHEDULED</span>
            </div>
          )}
        </div>
      </div>

      {/* Main Video Viewport (Light/Clean Styled Container) */}
      <div
        ref={containerRef}
        onMouseMove={handleMouseMove}
        onTouchStart={() => {
          if (!isLoading) setShowControls(true);
        }}
        className="relative w-full aspect-video bg-black rounded-2xl overflow-hidden border border-gray-200 shadow-sm group select-none"
      >
        {/* Direct HTML5 Video Element */}
        <video
          ref={videoRef}
          playsInline
          autoPlay
          muted={isMuted}
          preload="auto"
          tabIndex={0}
          // @ts-ignore
          webkit-playsinline="true"
          // @ts-ignore
          autoPictureInPicture="true"
          x-webkit-airplay="allow"
          x5-video-player-type="h5"
          className="w-full h-full object-contain cursor-pointer focus:outline-hidden"
          onClick={togglePlay}
          onPlay={() => {
            isPlayingRef.current = true;
            setIsPlaying(true);
          }}
          onPause={() => {
            if (document.visibilityState !== 'hidden') {
              isPlayingRef.current = false;
              setIsPlaying(false);
            }
          }}
        />

        {/* Samsung TV / Smart TV Remote "Press OK to Play" Overlay (Only if browser blocked autoplay) */}
        {(!isPlaying && !isLoading && !hasError && tvAutoplayBlocked) && (
          <div 
            onClick={handleTvStartPlayback}
            className="absolute inset-0 z-25 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center p-6 text-center cursor-pointer select-none group"
          >
            <div className="w-18 h-18 sm:w-22 sm:h-22 rounded-full bg-white text-black flex items-center justify-center shadow-2xl transition-transform group-hover:scale-110 group-active:scale-95 border-4 border-amber-500">
              <Play className="w-9 h-9 sm:w-11 sm:h-11 fill-current ml-1" />
            </div>
            <div className="mt-4 space-y-1">
              <h3 className="text-base sm:text-xl font-black text-white tracking-tight">
                PRESS OK ON TV REMOTE TO WATCH
              </h3>
              <p className="text-xs text-neutral-300 max-w-md mx-auto">
                {stream.name} • {selectedQuality} HD Live Stream
              </p>
            </div>
            <div className="mt-3 flex items-center space-x-2 bg-white/10 px-3.5 py-1.5 rounded-full border border-white/20 text-[11px] font-bold text-amber-300">
              <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse" />
              <span>Samsung TV Remote Ready (Press Enter / OK)</span>
            </div>
          </div>
        )}

        {/* Fast Initial Connecting Indicator: Sleek, lightweight, non-blocking */}
        {isLoading && !hasError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 backdrop-blur-xs z-20 pointer-events-none p-4 transition-opacity duration-300">
            <div className="relative flex items-center justify-center">
              <div className="w-11 h-11 rounded-full border-3 border-white/20 border-t-orange-500 animate-spin" />
              <div className="absolute w-2 h-2 rounded-full bg-orange-500 animate-ping" />
            </div>
            <p className="text-xs font-bold text-white mt-3 tracking-wide drop-shadow-sm">
              Connecting {selectedQuality} HD...
            </p>
          </div>
        )}

        {/* Mid-stream Buffer Indicator: Keeps video frame visible underneath with zero blackout */}
        {isBuffering && !isLoading && !hasError && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
            <div className="w-11 h-11 rounded-full border-3 border-white/30 border-t-white animate-spin drop-shadow-lg" />
          </div>
        )}

        {/* Error Notice */}
        {hasError && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-white/95 dark:bg-[#0c0c0e]/95 p-4 text-center z-30">
            <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 flex items-center justify-center mb-2.5">
              <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400" />
            </div>
            <h3 className="text-sm font-semibold text-gray-900 dark:text-neutral-100 mb-0.5">Stream Connecting</h3>
            <p className="text-xs text-gray-500 dark:text-neutral-400 max-w-xs mb-3 leading-relaxed">
              {errorMessage || 'Direct stream temporarily initializing.'}
            </p>
            <button
              onClick={() => {
                retryCountRef.current = 0;
                loadHlsStream();
              }}
              className="flex items-center space-x-1.5 bg-black hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-xs font-semibold px-4 py-2 rounded-full transition cursor-pointer shadow-xs active:scale-95"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry Feed</span>
            </button>
          </div>
        )}

        {/* Controls Overlay: Only shown when video is ready & user hovers/taps */}
        {!isLoading && !hasError && (
          <div
            className={`absolute inset-0 flex flex-col justify-between p-3 sm:p-4 bg-gradient-to-t from-black/50 via-transparent to-black/20 transition-opacity duration-200 pointer-events-none z-10 ${
              showControls || !isPlaying ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {/* Top Bar: Compact title badge */}
            <div className="flex items-center justify-between pointer-events-auto">
              <div className="flex items-center space-x-1.5 bg-white/90 dark:bg-[#141416]/90 border border-gray-200 dark:border-white/10 px-2 py-0.5 rounded-lg shadow-xs backdrop-blur-xs max-w-[70%]">
                <span className="text-[11px] font-semibold text-gray-900 dark:text-neutral-100 truncate">
                  {stream.name}
                </span>
              </div>
            </div>

            {/* Center Play/Pause Touch Button */}
            <div className="flex items-center justify-center pointer-events-auto">
              <button
                onClick={togglePlay}
                className="w-12 h-12 rounded-full bg-white/90 hover:bg-white dark:bg-[#141416]/90 dark:hover:bg-[#141416] text-gray-900 dark:text-white flex items-center justify-center shadow-lg border border-gray-200 dark:border-white/10 transition-transform active:scale-90 cursor-pointer"
                aria-label={isPlaying ? 'Pause' : 'Play'}
              >
                {isPlaying ? (
                  <Pause className="w-5 h-5 fill-current" />
                ) : (
                  <Play className="w-5 h-5 fill-current ml-0.5" />
                )}
              </button>
            </div>

            {/* Bottom Controls Bar */}
            <div className="flex items-center justify-between gap-2 pointer-events-auto bg-white/95 dark:bg-[#141416]/95 backdrop-blur-md px-3 py-1.5 rounded-xl border border-gray-200 dark:border-white/10 shadow-md text-gray-800 dark:text-neutral-200">
              <div className="flex items-center space-x-2.5">
                <button
                  onClick={togglePlay}
                  className="text-gray-700 dark:text-neutral-300 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                </button>

                <div className="flex items-center space-x-1.5 group/vol">
                  <button
                    onClick={toggleMute}
                    className="text-gray-700 dark:text-neutral-300 hover:text-black dark:hover:text-white transition-colors cursor-pointer"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="w-3.5 h-3.5 text-red-500" />
                    ) : (
                      <Volume2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <input
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={isMuted ? 0 : volume}
                    onChange={handleVolumeChange}
                    className="w-14 h-1 accent-black dark:accent-white bg-gray-200 dark:bg-white/20 rounded-lg cursor-pointer hidden sm:block"
                  />
                </div>

                {/* Live Indicator */}
                <button
                  onClick={() => {
                    retryCountRef.current = 0;
                    loadHlsStream();
                  }}
                  className="flex items-center space-x-1 text-[10px] font-bold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800/60 px-1.5 py-0.5 rounded transition cursor-pointer"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-red-600 dark:bg-red-400 animate-pulse"></span>
                  <span>LIVE</span>
                </button>
              </div>

              {/* Right: Settings Wheel & Fullscreen */}
              <div className="flex items-center space-x-1">
                {/* Settings Wheel */}
                <div className="relative">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setShowSettingsMenu((prev) => !prev);
                      setSettingsSubmenu('main');
                    }}
                    className={`p-1 rounded-lg transition cursor-pointer ${
                      showSettingsMenu
                        ? 'bg-gray-200 dark:bg-white/20 text-black dark:text-white'
                        : 'text-gray-600 dark:text-neutral-400 hover:text-black dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/[0.08]'
                    }`}
                    title="Player Settings"
                  >
                    <Settings className="w-3.5 h-3.5" />
                  </button>

                  {/* Settings Popover */}
                  {showSettingsMenu && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute bottom-full right-0 mb-2 w-48 bg-white/98 dark:bg-[#141416]/98 backdrop-blur-md border border-gray-200 dark:border-white/10 rounded-xl shadow-xl py-1.5 px-1 z-30 text-xs font-semibold text-gray-800 dark:text-neutral-200"
                    >
                      {settingsSubmenu === 'main' && (
                        <div className="space-y-0.5">
                          {/* Quality selector */}
                          <button
                            onClick={() => setSettingsSubmenu('quality')}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.08] text-left cursor-pointer"
                          >
                            <span className="text-gray-600 dark:text-neutral-400 font-medium">Quality</span>
                            <span className="text-[11px] font-bold text-gray-900 dark:text-neutral-100 bg-gray-100 dark:bg-white/[0.08] px-1.5 py-0.5 rounded">
                              {selectedQuality} ›
                            </span>
                          </button>

                          {/* Captions toggle */}
                          <button
                            onClick={() => setSettingsSubmenu('captions')}
                            className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.08] text-left cursor-pointer"
                          >
                            <span className="text-gray-600 dark:text-neutral-400 font-medium">Captions</span>
                            <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                              captionsEnabled ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300' : 'bg-gray-100 dark:bg-white/[0.08] text-gray-500 dark:text-neutral-400'
                            }`}>
                              {captionsEnabled ? 'On ›' : 'Off ›'}
                            </span>
                          </button>
                        </div>
                      )}

                      {settingsSubmenu === 'quality' && (
                        <div>
                          <button
                            onClick={() => setSettingsSubmenu('main')}
                            className="w-full flex items-center space-x-1 px-2.5 py-1 text-[11px] text-gray-500 dark:text-neutral-400 hover:text-gray-900 dark:hover:text-white border-b border-gray-100 dark:border-white/[0.06] mb-1 cursor-pointer"
                          >
                            <span>‹ Back</span>
                          </button>
                          <div className="space-y-0.5">
                            {availableQualities.map((q) => (
                              <button
                                key={q}
                                onClick={() => {
                                  onQualityChange(q);
                                  setShowSettingsMenu(false);
                                }}
                                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left cursor-pointer ${
                                  selectedQuality === q ? 'bg-black dark:bg-white text-white dark:text-neutral-900 font-bold' : 'hover:bg-gray-100 dark:hover:bg-white/[0.08] text-gray-800 dark:text-neutral-200'
                                }`}
                              >
                                <span>{q}</span>
                                {selectedQuality === q && <Check className="w-3 h-3" />}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {settingsSubmenu === 'captions' && (
                        <div>
                          <button
                            onClick={() => setSettingsSubmenu('main')}
                            className="w-full flex items-center space-x-1 px-2.5 py-1 text-[11px] text-gray-500 dark:text-neutral-400 hover:text-gray-900 dark:hover:text-white border-b border-gray-100 dark:border-white/[0.06] mb-1 cursor-pointer"
                          >
                            <span>‹ Back</span>
                          </button>
                          <div className="space-y-0.5">
                            <button
                              onClick={() => {
                                setCaptionsEnabled(false);
                                setShowSettingsMenu(false);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left cursor-pointer ${
                                !captionsEnabled ? 'bg-black dark:bg-white text-white dark:text-neutral-900 font-bold' : 'hover:bg-gray-100 dark:hover:bg-white/[0.08] text-gray-800 dark:text-neutral-200'
                              }`}
                            >
                              <span>Off (Default)</span>
                              {!captionsEnabled && <Check className="w-3 h-3" />}
                            </button>
                            <button
                              onClick={() => {
                                setCaptionsEnabled(true);
                                setShowSettingsMenu(false);
                              }}
                              className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left cursor-pointer ${
                                captionsEnabled ? 'bg-black dark:bg-white text-white dark:text-neutral-900 font-bold' : 'hover:bg-gray-100 dark:hover:bg-white/[0.08] text-gray-800 dark:text-neutral-200'
                              }`}
                            >
                              <span>On</span>
                              {captionsEnabled && <Check className="w-3 h-3" />}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  onClick={toggleFullscreen}
                  className="text-gray-600 dark:text-neutral-300 hover:text-black dark:hover:text-white p-1 rounded-lg hover:bg-gray-100 dark:hover:bg-white/[0.08] transition cursor-pointer"
                  title={isFullscreen ? 'Exit Fullscreen' : 'Fullscreen'}
                >
                  {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
