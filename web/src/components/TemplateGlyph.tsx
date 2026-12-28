import { PALETTE } from "@/lib/data";
import type { TemplateDef } from "@/lib/types";

export function TemplateGlyph({
  template,
  size = 88,
  className,
}: {
  template: TemplateDef;
  size?: number;
  className?: string;
}) {
  const height = Math.max(24, Math.round((size * template.height) / template.width));
  return (
    <svg
      className={className}
      width={size}
      height={height}
      viewBox={`0 0 ${template.width} ${template.height}`}
      role="img"
      aria-label={`${template.name} stencil preview`}
      shapeRendering="crispEdges"
    >
      <rect x="0" y="0" width={template.width} height={template.height} fill="#15130f" />
      {template.cells.map((byte, index) =>
        byte === 0 ? null : (
          <rect
            key={index}
            x={index % template.width}
            y={Math.floor(index / template.width)}
            width="1"
            height="1"
            fill={PALETTE[byte - 1]}
          />
        ),
      )}
    </svg>
  );
}
