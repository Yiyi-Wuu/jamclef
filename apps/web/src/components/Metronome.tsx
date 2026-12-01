// One light per beat in the bar. The current beat lights up; beat 1 is accented.
interface MetronomeProps {
  beatsPerBar: number;
  /** The current beat (starting at 1), or null when stopped. */
  activeBeat: number | null;
}

export function Metronome({ beatsPerBar, activeBeat }: MetronomeProps) {
  return (
    <div className="metronome" aria-hidden="true">
      {Array.from({ length: beatsPerBar }, (_, i) => {
        const beat = i + 1;
        const classes = ["metronome-light"];
        if (beat === 1) classes.push("is-downbeat");
        if (beat === activeBeat) classes.push("is-active");
        return <span key={beat} className={classes.join(" ")} />;
      })}
    </div>
  );
}
