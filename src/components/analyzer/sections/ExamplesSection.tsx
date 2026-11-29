type Props = {
  onLoadExample: (text: string) => void;
};

const example1 = `Deck
4 Monastery Swiftspear
4 Soul-Scar Mage
4 Emberheart Challenger
4 Kumano Faces Kakkazan
4 Monstrous Rage
4 Lightning Strike
4 Play with Fire
4 Burst Lightning
4 Reckless Rage
4 Mishra's Foundry
20 Mountain
Sideboard
2 Abrade`;

const example2 = `Deck
4 Llanowar Elves
4 Elvish Mystic
4 Jaspera Sentinel
4 Dwynen's Elite
4 Elvish Warmaster
4 Elvish Visionary
4 Elvish Clancaller
4 Elvish Archdruid
4 Leaf-Crowned Visionary
4 Collected Company
20 Forest`;

const example3 = `Deck
4 Lightning Strike
4 Monastery Swiftspear
4 Play with Fire
4 Reinforced Ronin
4 Firebrand Archer
4 Kessig Flamebreather
4 Guttersnipe
4 Lightning Bolt
4 Lava Dart
24 Mountain`;

export default function ExamplesSection({ onLoadExample }: Props) {
  return (
    <div className="panel examples-panel">
      <h2>Prueba con un mazo de ejemplo</h2>
      <p className="muted">Listas didácticas de 60 cartas para explorar el análisis, no listas competitivas verificadas. Selecciona el formato indicado para las recomendaciones.</p>
      <button onClick={() => onLoadExample(example1)}>Mono Red agresivo (Pioneer)</button>{" "}
      <button onClick={() => onLoadExample(example2)}>Elfos y Collected Company (Pioneer)</button>{" "}
      <button onClick={() => onLoadExample(example3)}>Mono Red de hechizos (Modern)</button>
    </div>
  );
}
