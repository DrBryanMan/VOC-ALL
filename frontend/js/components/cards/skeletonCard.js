/**
 * Skeleton Card Component
 */

export function renderSkeletonGrid(count = 12, isListMode = false) {
  return Array.from({ length: count }, () => `
    <div class="ui-card skeleton-card ${isListMode ? 'list-mode' : ''}">
      <div class="card-poster-wrapper skeleton-poster skeleton-shimmer"></div>
      <div class="card-content">
        <div class="skeleton-line skeleton-shimmer long"></div>
        <div class="skeleton-line skeleton-shimmer medium"></div>
        <div class="card-footer-info skeleton-footer">
          <div class="skeleton-line skeleton-shimmer short"></div>
          <div class="skeleton-line skeleton-shimmer short"></div>
        </div>
      </div>
    </div>
  `).join('');
}

export function renderTeamLargeSkeletonGrid(count = 6) {
  return Array.from({ length: count }, () => `
    <div class="team-card-large skeleton-card">
      <div class="team-large-header">
        <div class="team-large-logo-wrap skeleton-shimmer"></div>
        <div class="team-large-info">
          <div class="skeleton-line skeleton-shimmer medium"></div>
          <div class="skeleton-line skeleton-shimmer short"></div>
        </div>
      </div>
      <div class="team-large-releases">
        <div class="skeleton-line skeleton-shimmer short team-skeleton-section-title"></div>
        <div class="team-large-releases-row">
          <div class="team-large-release-item">
            <div class="team-large-release-poster skeleton-shimmer"></div>
            <div class="skeleton-line skeleton-shimmer long"></div>
          </div>
          <div class="team-large-release-item">
            <div class="team-large-release-poster skeleton-shimmer"></div>
            <div class="skeleton-line skeleton-shimmer long"></div>
          </div>
          <div class="team-large-release-item">
            <div class="team-large-release-poster skeleton-shimmer"></div>
            <div class="skeleton-line skeleton-shimmer long"></div>
          </div>
        </div>
      </div>
      <div class="team-large-footer">
        <div class="skeleton-line skeleton-shimmer short"></div>
        <div class="skeleton-line skeleton-shimmer short"></div>
      </div>
    </div>
  `).join('');
}
