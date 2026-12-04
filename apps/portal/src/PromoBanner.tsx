export interface PromoBannerData {
  id: string;
  title: string;
  subtitle: string;
  eyebrow: string;
  assetSymbol: string;
  ctaLabel: string;
  ctaUrl: string;
  imageUrl: string;
  priority: number;
  active: boolean;
}

export interface BannerLevelInfo {
  name: string;
  description: string;
  priority: number;
  badgeColor: string;
  benefits: string[];
}

interface PromoBannerProps {
  promo: PromoBannerData | null;
  currentLevel: BannerLevelInfo | null;
  nextLevel: BannerLevelInfo | null;
  onExploreMarket: () => void;
}

const FALLBACK_PROMO = {
  eyebrow: 'DESTACADO',
  title: 'Potenciá tu cuenta con cripto',
  subtitle: 'Explorá BTC, ETH y otros mercados desde el terminal de operaciones.',
  assetSymbol: 'BTC',
  ctaLabel: 'Ir a Market',
};

export default function PromoBanner({ promo, currentLevel, nextLevel, onExploreMarket }: PromoBannerProps) {
  const asset = (promo?.assetSymbol || FALLBACK_PROMO.assetSymbol).trim().toUpperCase();
  const eyebrow = promo?.eyebrow?.trim() || FALLBACK_PROMO.eyebrow;
  const title = promo?.title?.trim() || FALLBACK_PROMO.title;
  const subtitle = promo?.subtitle?.trim() || FALLBACK_PROMO.subtitle;
  const ctaLabel = promo?.ctaLabel?.trim() || FALLBACK_PROMO.ctaLabel;
  const ctaUrl = promo?.ctaUrl?.trim();
  const benefits = (nextLevel?.benefits ?? []).filter(Boolean).slice(0, 2);
  const fallbackBenefit = nextLevel?.description?.trim();

  return <aside className="portal-promo-banner" aria-label="Promoción y nivel de cuenta">
    <div className="portal-promo-left">
      {promo?.imageUrl ? <img className="portal-promo-image" src={promo.imageUrl} alt=""/> : null}
      <span className="portal-promo-eyebrow">{eyebrow}</span>
      <div className="portal-promo-heading">
        <span className="portal-promo-coin">{asset.slice(0, 4) || 'BTC'}</span>
        <div className="portal-promo-copy">
          <h3>{title}</h3>
          <p>{subtitle}</p>
        </div>
      </div>
      {ctaUrl ? <a className="portal-promo-cta" href={ctaUrl} target="_blank" rel="noopener noreferrer">{ctaLabel}</a> : <button type="button" className="portal-promo-cta" onClick={onExploreMarket}>{ctaLabel}</button>}
    </div>
    <div className="portal-promo-right">
      <div className="portal-promo-level-current">
        <span>Tu nivel actual</span>
        <strong style={currentLevel?.badgeColor ? { color: currentLevel.badgeColor } : undefined}>{currentLevel?.name ?? 'Sin nivel'}</strong>
        {currentLevel?.description ? <small>{currentLevel.description}</small> : null}
      </div>
      <div className="portal-promo-level-arrow" aria-hidden="true">→</div>
      <div className="portal-promo-level-next">
        <span>{nextLevel ? 'Beneficios del siguiente nivel' : 'Nivel máximo'}</span>
        <strong>{nextLevel?.name ?? 'Ya disfrutás todos los beneficios'}</strong>
        {nextLevel ? (
          benefits.length ? <ul>{benefits.map((benefit) => <li key={benefit}>{benefit}</li>)}</ul> : fallbackBenefit ? <p>{fallbackBenefit}</p> : null
        ) : <p>Estás en el nivel más alto disponible.</p>}
      </div>
    </div>
  </aside>;
}
