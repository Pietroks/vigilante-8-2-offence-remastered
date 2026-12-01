// Original XA dialogue and STR movies, streamed only on demand.
export class NativeMediaPlayer {
  constructor({ audioEngine, fetcher = fetch, createAudio = () => new Audio(), random = Math.random, onStatus = () => {}, onPauseChange = () => {} }) {
    Object.assign(this, { audioEngine, fetcher, createAudio, random, onStatus, onPauseChange });
    this.manifest = null;
    this.loading = null;
    this.voice = null;
    this.request = 0;
    this.videoRequest = 0;
    this.isOpen = false;
    audioEngine.onMuteChanged = () => this.syncMute();
  }

  async load() {
    if (this.manifest) return this.manifest;
    if (!this.loading) {
      this.loading = (async () => {
        const response = await this.fetcher('/assets/media/manifest.json');
        if (!response.ok) throw new Error('Mídia original indisponível.');
        const manifest = await response.json();
        if (!Array.isArray(manifest.voices) || !Array.isArray(manifest.videos)) throw new Error('Catálogo de mídia inválido.');
        this.manifest = manifest;
        return manifest;
      })().finally(() => { this.loading = null; });
    }
    return this.loading;
  }

  syncMute() {
    if (this.voice) this.voice.muted = this.audioEngine.muted;
    if (this.video) this.video.muted = this.audioEngine.muted;
  }

  stopVoice() {
    ++this.request;
    if (this.voice) {
      this.voice.onended = null;
      this.voice.onerror = null;
      this.voice.pause();
      this.voice.removeAttribute('src');
      this.voice.load();
      this.voice = null;
    }
    this.audioEngine.setMediaMix?.(this.isOpen ? 'video' : null);
  }

  async playOutcomeVoice(vehicleIndex, success) {
    this.stopVoice();
    if (this.isOpen || this.audioEngine.muted) return false;
    const request = this.request;
    try {
      const manifest = await this.load();
      if (request !== this.request || this.isOpen || this.audioEngine.muted) return false;
      // Native result routine: even channels on victory, odd on defeat, 3 variants.
      const clips = manifest.voices.find((v) => v.vehicle_index === vehicleIndex)?.clips
        .filter((c) => c.channel < 6 && c.outcome === (success ? 'win' : 'loss')) || [];
      if (!clips.length) return false;
      const clip = clips[Math.min(clips.length - 1, Math.floor(this.random() * clips.length))];
      const voice = this.createAudio();
      this.voice = voice;
      voice.preload = 'none';
      voice.src = `/${clip.file}`;
      voice.volume = Math.min(1, this.audioEngine.sfxVolume ?? 0.86);
      this.syncMute();
      const finish = () => { if (this.voice === voice) this.stopVoice(); };
      voice.onended = finish;
      voice.onerror = () => { finish(); this.onStatus('Não foi possível reproduzir a fala.'); };
      this.audioEngine.setMediaMix?.('voice');
      await voice.play();
      // A pending play can resolve after the user switches vehicle/restarts.
      if (request !== this.request) { voice.pause(); return false; }
      return true;
    } catch {
      if (request === this.request) {
        this.stopVoice();
        this.onStatus('Fala indisponível. Use os botões de falas originais para tentar novamente.');
      }
      return false;
    }
  }

  bindDialog(dialog) {
    this.dialog = dialog;
    this.video = dialog.querySelector('video');
    this.selector = dialog.querySelector('select');
    this.status = dialog.querySelector('[role="status"]');
    dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
    dialog.querySelector('[data-play]').addEventListener('click', () => this.playSelectedVideo());
    this.selector.addEventListener('change', () => {
      this.releaseVideo();
      this.status.textContent = 'Selecione Assistir para iniciar.';
    });
    this.video.addEventListener('error', () => { this.status.textContent = 'Vídeo indisponível. Escolha outra cena ou tente novamente.'; });
    dialog.addEventListener('close', () => {
      this.isOpen = false;
      this.releaseVideo();
      this.audioEngine.setMediaMix?.(null);
      this.onPauseChange(false);
    });
  }

  releaseVideo() {
    ++this.videoRequest;
    if (!this.video) return;
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
  }

  async openCinema() {
    if (!this.dialog || this.isOpen) return;
    this.isOpen = true;
    this.stopVoice();
    this.dialog.showModal();
    this.audioEngine.stopAllArenaLoops?.();
    this.onPauseChange(true);
    this.status.textContent = 'Carregando catálogo…';
    try {
      const manifest = await this.load();
      if (!this.isOpen) return;
      this.selector.replaceChildren();
      for (const movie of manifest.videos) {
        const option = this.selector.ownerDocument.createElement('option');
        option.value = movie.id;
        option.textContent = movie.label;
        this.selector.appendChild(option);
      }
      this.selector.value = manifest.videos.some((v) => v.id === 'intro') ? 'intro' : manifest.videos[0]?.id || '';
      this.status.textContent = manifest.videos.length ? 'Inclui finais da história. Escolha uma cena e selecione Assistir.' : 'Nenhuma cena disponível nesta instalação.';
    } catch {
      if (this.isOpen) this.status.textContent = 'Não foi possível carregar o catálogo de cenas.';
    }
  }

  async playSelectedVideo() {
    const movie = this.manifest?.videos.find((v) => v.id === this.selector.value);
    if (!this.isOpen || !movie) return;
    this.releaseVideo();
    const request = this.videoRequest;
    this.video.src = `/${movie.file}`;
    this.syncMute();
    this.status.textContent = movie.label;
    try { await this.video.play(); }
    catch { if (this.isOpen && request === this.videoRequest) this.status.textContent = 'Use o botão de reprodução do vídeo para assistir.'; }
  }
}
