import { List } from "@avazal/ui/components/list/list";
import { Notice } from "@avazal/ui/components/notice/notice";
import { SkeletonScope } from "@avazal/ui/components/ui/skeleton-scope";
import { cn } from "@avazal/ui/lib/utils";
import { type MouseEvent, useRef } from "react";
import { queryTerms } from "@/chat/search/search-highlight";
import { searchLookups } from "@/chat/search/search-lookups";
import type { SearchView } from "@/chat/view/chat-view";
import { HomeScreen } from "@/components/chat/home/home-screen";
import { SearchFilterMenus } from "@/components/chat/search/filters/search-filter-menus";
import { SearchResults } from "@/components/chat/search/results/search-results";
import { SearchHeader } from "@/components/chat/search/search-header";
import { SearchStart } from "@/components/chat/search/search-start";
import { useResultCursor } from "@/components/chat/search/use-result-cursor";
import { useSearchScreen } from "@/components/chat/search/use-search-screen";
import { useChatDirectory } from "@/components/chat/shell/chat-context";

const opensResult = (event: MouseEvent) =>
  event.target instanceof Element &&
  event.target.closest("[data-row-link]") !== null;

export function SearchScreen({ view }: { readonly view: SearchView }) {
  const directory = useChatDirectory();
  const search = useSearchScreen(view);
  const results = useRef<HTMLDivElement>(null);
  const cursor = useResultCursor(results);
  const onFilters = (filters: SearchView["filters"]) =>
    search.show({ filters });
  const body = () => {
    if (!search.searched) {
      return <SearchStart onSearch={search.submit} />;
    }
    if (search.failed) {
      return (
        <div className="flex justify-center px-6 pt-16 pb-10">
          <Notice variant="failure">
            <Notice.Icon />
            <Notice.Body>
              <Notice.Title>Search isn't working</Notice.Title>
              <Notice.Text>
                {directory.provider === "local"
                  ? "Try again in a moment."
                  : "Slack didn't answer. Try again in a moment."}
              </Notice.Text>
            </Notice.Body>
            <Notice.Action onClick={search.retry}>Try again</Notice.Action>
          </Notice>
        </div>
      );
    }
    return (
      <SkeletonScope loading={search.loading}>
        <SearchResults
          growing={search.growing}
          lookups={searchLookups(search.page, directory)}
          onFilters={onFilters}
          onMore={search.more}
          page={search.page}
          terms={queryTerms(view.query)}
          view={view}
        />
      </SkeletonScope>
    );
  };
  return (
    <HomeScreen data-design="chat-search">
      <SearchHeader
        aside={
          <SearchFilterMenus filters={view.filters} onFilters={onFilters} />
        }
        cursor={cursor}
        onClose={search.close}
        onQuery={(query) => search.show({ query })}
        onSubmit={search.submit}
        query={view.query}
      />
      <div
        className={cn(
          "flex min-h-0 flex-1 flex-col transition-opacity",
          search.pending && !search.loading && "opacity-70"
        )}
        onClickCapture={(event) => {
          if (opensResult(event)) {
            search.remember();
          }
        }}
        ref={results}
      >
        <List.Provider {...cursor.controller}>{body()}</List.Provider>
      </div>
    </HomeScreen>
  );
}
