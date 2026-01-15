import {Component, DestroyRef, OnInit, ModelSignal, model, Signal, computed} from "@angular/core";
import {FontAwesomeModule} from "@fortawesome/angular-fontawesome";
import {FormsModule, ReactiveFormsModule} from "@angular/forms";
import {UserApiService} from "../services/user-api.service";
import {User} from "../models/user";
import {TenantApiService} from "../services/tenant-api.service";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {finalize, forkJoin} from "rxjs";
import {ToastService} from "../services/toast.service";
import {UserRole} from "../models/user-role";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faRightToBracket, faSearch} from "@fortawesome/free-solid-svg-icons";
import {SpinnersComponent} from "./ui/spinners.component";
import {CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollViewport} from "@angular/cdk/scrolling";
import {AuthService} from "../services/auth.service";
import {Router} from "@angular/router";
import {LayoutService} from "../services/layout.service";

@Component({
  selector: "app-debug-impersonate",
  standalone: true,
  imports: [
    FontAwesomeModule,
    FormsModule,
    ReactiveFormsModule,
    CdkFixedSizeVirtualScroll,
    CdkVirtualForOf,
    CdkVirtualScrollViewport,
    SpinnersComponent
  ],
  template: `
    <div class="d-flex flex-column h-100">
      <div class="border-bottom p-3">
        <div class="input-group">
          <div class="border border-end-0 rounded-start px-3 py-2">
            <fa-icon [icon]="fasSearch" />
          </div>
          <input [(ngModel)]="searchQuery" class="form-control" [disabled]="loading" [placeholder]="'Search'" />
        </div>
      </div>
      <div class="flex-grow-1 minh-0">
        @if (loading) {
          <div class="d-flex align-items-center justify-content-center h-100">
            <ui-spinners />
          </div>
        } @else {
          <cdk-virtual-scroll-viewport itemSize="64" class="h-100" minBufferPx="500" maxBufferPx="500">
            <div *cdkVirtualFor="let user of filteredUsers(); let i = index"
                 class="d-flex align-items-center gap-3 w-100 px-3 py-2" [class.border-top]="i > 0">
              <div class="flex-grow-1 text-truncate">
                <div>{{ user.firstName }} {{ user.lastName }} ({{ user.username }})</div>
                <div class="small text-muted"><span class="code">{{ user.tenantCode }}</span> - {{ user.tenantName }}</div>
              </div>
              <button class="btn btn-primary rounded-circle" (click)="impersonate(user.id)">
                <fa-icon [icon]="fasRightToBracket"></fa-icon>
              </button>
            </div>
          </cdk-virtual-scroll-viewport>
        }
      </div>
    </div>

  `
})
export class DebugImpersonateComponent implements OnInit {

  protected loading: boolean = true;

  protected users: (User & { tenantCode: string, tenantName: string })[] = [];

  protected readonly searchQuery: ModelSignal<string> = model<string>('');

  protected readonly filteredUsers: Signal<(User & { tenantCode: string, tenantName: string })[]> =
    computed<(User & { tenantCode: string, tenantName: string })[]>(() => {

      const searchQuery = this.searchQuery();

      return !searchQuery.trim() ? this.users : this.users.filter(user =>
        user.tenantCode.toLowerCase().includes(searchQuery.toLowerCase())
        || user.tenantName.toLowerCase().includes(searchQuery.toLowerCase())
        || user.username.toLowerCase().includes(searchQuery.toLowerCase())
        || user.firstName.toLowerCase().includes(searchQuery.toLowerCase())
        || user.firstName.toLowerCase().includes(searchQuery.toLowerCase()));
    });

  protected readonly fasRightToBracket: IconDefinition = faRightToBracket;
  protected readonly fasSearch: IconDefinition = faSearch;

  constructor(private readonly tenantApiService: TenantApiService,
              private readonly userApiService: UserApiService,
              private readonly authService: AuthService,
              private readonly router: Router,
              private readonly layoutService: LayoutService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    forkJoin([
      this.tenantApiService.getTenants(),
      this.userApiService.getUsersGlobal()
    ]).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading = false)
    ).subscribe({
      next: ([tenants, users]) => this.users = users
        .filter(user => user.role != UserRole.Superadmin)
        .map(user => {

          const tenant = tenants.find(tenant => tenant.id === user.tenantId);

          return ({ ...user, tenantCode: tenant?.tenantCode?.toString() ?? '', tenantName: tenant?.name ?? '' });
        })
        .filter(user => user.tenantCode && user.tenantName)
        .sort((a, b) =>
          a.tenantName > b.tenantName ? 1 : b.tenantName > a.tenantName ? -1 :
            a.firstName + a.lastName > b.firstName + b.lastName ? 1 : -1),
      error: () => this.toastService.error()
    });
  }

  impersonate(id: number) {

    this.userApiService.impersonateUser(id).pipe(
      takeUntilDestroyed(this.destroyRef)
    ).subscribe({
      next: async result => {

        if (!result.element) {
          this.toastService.error(result.error);
        } else {
          await this.authService.login(result.element.token, result.element.refreshToken, result.element.id);
          this.layoutService.setShowDebug(false);
          await this.router.navigate(['/']);
        }
      },
      error: () => this.toastService.error()
    });
  }
}
