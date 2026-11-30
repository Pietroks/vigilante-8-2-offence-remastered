export class MusicPlaylist {
  constructor(tracks, { previousId = null, random = Math.random } = {}) {
    this.tracks = tracks;
    this.currentId = previousId;
    this.random = random;
    this.remaining = [];
  }

  select(id) {
    this.currentId = id;
    this.remaining = this.remaining.filter((track) => track.id !== id);
  }

  next() {
    if (!this.tracks.length) return null;
    if (!this.remaining.length) {
      this.remaining = [...this.tracks];
      for (let i = this.remaining.length - 1; i > 0; i--) {
        const j = Math.floor(this.random() * (i + 1));
        [this.remaining[i], this.remaining[j]] = [this.remaining[j], this.remaining[i]];
      }
      if (this.remaining.length > 1 && this.remaining[0].id === this.currentId) {
        [this.remaining[0], this.remaining[1]] = [this.remaining[1], this.remaining[0]];
      }
    }
    const track = this.remaining.shift();
    this.currentId = track.id;
    return track;
  }
}
