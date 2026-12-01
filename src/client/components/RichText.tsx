import { Fragment } from "react";
import { imageUrl, isImage, type Block, type ImageBlock, type TextBlock } from "../../shared/richtext";
import { Linkified } from "./PostCard";

// Looks, here and in the editor (DocumentEditor.tsx): .rich-text in styles.css

/** A page of text and images, as visitors see it. */
export function RichText({ blocks }: { blocks: Block[] }) {
  return (
    <div className="rich-text">
      {blocks.map((b, i) => (
        <Fragment key={i}>{isImage(b) ? <Picture block={b} /> : <Paragraph block={b} />}</Fragment>
      ))}
    </div>
  );
}

function Picture({ block: { image, alt, width, height, size, side } }: { block: ImageBlock }) {
  return (
    <figure
      className="doc-image"
      data-side={side}
      data-size={size ?? undefined}
      style={size === null ? undefined : ({ "--size": `${size}%` } as React.CSSProperties)}
    >
      <img src={imageUrl(image)} alt={alt} width={width} height={height} />
    </figure>
  );
}

function Paragraph({ block: { align, runs } }: { block: TextBlock }) {
  return (
    <p style={align && { textAlign: align }}>
      {runs.length === 0 ? (
        <br />
      ) : (
        runs.map((r, j) => (
          <span
            key={j}
            data-size={r.size}
            className={[r.bold && "font-bold", r.italic && "italic", r.underline && "underline"].filter(Boolean).join(" ") || undefined}
          >
            <Linkified text={r.text} />
          </span>
        ))
      )}
    </p>
  );
}
