import {Component, DestroyRef, OnInit} from '@angular/core';
import {ItemCircleComponent} from "./ui/item-circle.component";
import {TranslateModule} from "@ngx-translate/core";
import {takeUntilDestroyed} from "@angular/core/rxjs-interop";
import {finalize, forkJoin, mergeMap, of} from "rxjs";
import {ToastService} from "../services/toast.service";
import {SpinnersComponent} from "./ui/spinners.component";
import {IvrScriptNode} from "../models/ivr-script-node";
import {IvrFlowApiService} from "../services/ivr-flow-api.service";
import {catchError, map} from "rxjs/operators";
import {IconDefinition} from "@fortawesome/fontawesome-common-types";
import {faCodeBranch, faSave, faWarning} from "@fortawesome/free-solid-svg-icons";
import {FaIconComponent} from "@fortawesome/angular-fontawesome";
import {FormsModule} from "@angular/forms";

@Component({
  selector: 'app-ivr-flows',
  standalone: true,
  imports: [
    ItemCircleComponent,
    TranslateModule,
    SpinnersComponent,
    FaIconComponent,
    FormsModule
  ],
  template: `
    <div class="flex flex-column h-100">
      <div class="section-header border-bottom p-3">
        <fa-icon [icon]="fasCodeBranch" class="me-2"></fa-icon>
        <span>{{ 'ivr_flows.ivr_flows' | translate }}</span>
      </div>
      <div class="flex-grow-1 overflow-y-auto minh-0">
        @if (loading) {
          <div class="d-flex align-items-center justify-content-center h-100">
            <ui-spinners />
          </div>
        } @else {
          @if (ivrScriptNodes.length == 0) {
            <div class="d-flex align-items-center justify-content-center h-100">
              <div class="fs-6 fw-bold">{{ 'ivr_flows.no_ivr_flow_available' | translate }}</div>
            </div>
          } @else {
            @for (ivrScriptNode of ivrScriptNodes; track ivrScriptNode.flowId + '_' + ivrScriptNode.id) {
              <div class="border-bottom">
                <div class="d-flex align-items-center justify-content-between gap-3 ps-3">
                  <ui-item-circle [text]="ivrScriptNode.data.label" [size]="'sm'" />
                  <div class="flex-grow-1 text-truncate user-select-none minw-0 py-2">
                    <div>{{ ivrScriptNode.data.label }}</div>
                    <div class="small text-muted">
                      <fa-icon [icon]="fasCodeBranch" class="me-1"></fa-icon>
                      <span>{{ ivrScriptNode.flowName }}</span>
                    </div>
                    @if (!ivrScriptNode.flowEnabled) {
                      <div class="small text-warning">
                        <fa-icon [icon]="fasWarning" class="me-1"></fa-icon>
                        <span>{{ 'ivr_flows.ivr_flow_disabled' | translate }}</span>
                      </div>
                    }
                  </div>
                  <div class="d-flex align-items-center justify-content-between gap-3 pe-3">
                    <div class="form-check form-switch">
                      <input class="form-check-input" type="checkbox" role="switch" id="scriptNodeEnabledSwitch"
                             [disabled]="!ivrScriptNode.flowEnabled || updatingIvrFlowsIds.includes(ivrScriptNode.flowId)"
                             [checked]="isScriptNodeEnabled(ivrScriptNode)"
                             (change)="toggleScriptNodeEnabled(ivrScriptNode, $event)">
                    </div>
                    <button class="btn btn-primary rounded-circle" (click)="updateScriptNode(ivrScriptNode)"
                            [disabled]="!ivrScriptNode.flowEnabled || updatingIvrFlowsIds.includes(ivrScriptNode.flowId)">
                      <fa-icon [icon]="fasSave"></fa-icon>
                    </button>
                  </div>
                </div>
                @if (isScriptNodeEnabled(ivrScriptNode)) {
                  <div class="d-flex flex-wrap align-items-center gap-2 px-3 pb-2">
                    <div class="form-check form-switch me-3">
                      <label class="form-check-label" for="planScriptNodeSwitch">{{ 'ivr_flows.plan_script_node' | translate }}</label>
                      <input class="form-check-input" type="checkbox" role="switch" id="planScriptNodeSwitch"
                             [disabled]="!ivrScriptNode.flowEnabled || updatingIvrFlowsIds.includes(ivrScriptNode.flowId)"
                             [checked]="isScriptNodePlanned(ivrScriptNode)"
                             (change)="toggleScriptNodePlanned(ivrScriptNode, $event)">
                    </div>
                    <div class="d-flex align-items-center me-3">
                      <label class="form-label m-0 me-3">{{ 'ivr_flows.script_node_start' | translate }}</label>
                      <input type="date" class="form-control me-2" style="max-width: 150px;"
                             [(ngModel)]="ivrScriptNode.data.startDate"
                             [disabled]="!ivrScriptNode.flowEnabled || updatingIvrFlowsIds.includes(ivrScriptNode.flowId)
                                     || !isScriptNodePlanned(ivrScriptNode)" />
                      <input type="time" class="form-control" style="max-width: 100px;"
                             [(ngModel)]="ivrScriptNode.data.startTime"
                             [disabled]="!ivrScriptNode.flowEnabled || updatingIvrFlowsIds.includes(ivrScriptNode.flowId)
                                     || !isScriptNodePlanned(ivrScriptNode)" />
                    </div>
                    @if (isScriptNodePlanned(ivrScriptNode)) {
                      <div class="d-flex align-items-center">
                        <label class="form-label m-0 me-3">{{ 'ivr_flows.script_node_end' | translate }}</label>
                        <input type="date" class="form-control me-2" style="max-width: 150px;"
                               [(ngModel)]="ivrScriptNode.data.endDate"
                               [disabled]="!ivrScriptNode.flowEnabled || updatingIvrFlowsIds.includes(ivrScriptNode.flowId)" />
                        <input type="time" class="form-control" style="max-width: 100px;"
                               [(ngModel)]="ivrScriptNode.data.endTime"
                               [disabled]="!ivrScriptNode.flowEnabled || updatingIvrFlowsIds.includes(ivrScriptNode.flowId)" />
                      </div>
                    }
                  </div>
                }
              </div>
            }
          }
        }
      </div>
    </div>
  `
})
export class IvrFlowsComponent implements OnInit {

  protected loading: boolean = true;

  protected ivrScriptNodes: IvrScriptNode[] = [];

  protected updatingIvrFlowsIds: number[] = [];

  protected readonly defaultDate: Date = new Date(0);

  protected readonly defaultEndDate: Date = new Date(2999, 11, 31, 23, 59);

  protected readonly fasCodeBranch: IconDefinition = faCodeBranch;
  protected readonly fasWarning: IconDefinition = faWarning;
  protected readonly fasSave: IconDefinition = faSave;

  constructor(private readonly ivrFlowApiService: IvrFlowApiService,
              private readonly toastService: ToastService,
              private readonly destroyRef: DestroyRef) {}

  ngOnInit() {

    this.ivrFlowApiService.getIvrFlows().pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.loading = false),
      mergeMap(ivrFlows => forkJoin(ivrFlows
        .filter(ivrFlow => ivrFlow.hasScriptNode)
        .map(ivrFlow => this.ivrFlowApiService.getIvrFlow(ivrFlow.id).pipe(
          map(result => result.element),
          catchError(() => of(null))
        ))
      )),
      map(ivrFlows => ivrFlows.filter(ivrFlow => !!ivrFlow))
    ).subscribe({
      next: ivrFlows => {

        this.ivrScriptNodes = ivrFlows.flatMap(ivrFlow =>
          Object.values(JSON.parse(ivrFlow.jsonContent).drawflow.Home.data)
            .filter((node: any) => node.class == 'script')
            .map((node: any) => {

              if (!node.data.startDate) {

                node.data.startDate = this.dateToDateString(this.defaultDate);
                node.data.startTime = this.dateToTimeString(this.defaultDate);

                if (!node.data.endDate) {
                  node.data.endDate = this.dateToDateString(this.defaultDate);
                  node.data.endTime = this.dateToTimeString(this.defaultDate);
                }

              } else if (!node.data.endDate) {
                node.data.endDate = node.data.startDate;
                node.data.endTime = node.data.startTime;
              }

              return {
                ...node,
                flowId: ivrFlow.id,
                flowName: ivrFlow.name,
                flowEnabled: ivrFlow.enabled
              };
            }));
      },
      error: () => this.toastService.error()
    });
  }

  protected isScriptNodeEnabled(ivrScriptNode: IvrScriptNode): boolean {

    const startDate = new Date(`${ivrScriptNode.data.startDate}T${ivrScriptNode.data.startTime}`);
    const endDate = new Date(`${ivrScriptNode.data.endDate}T${ivrScriptNode.data.endTime}`);

    return this.dateToDateString(startDate) != this.dateToDateString(this.defaultDate)
      && this.dateToDateString(endDate) != this.dateToDateString(this.defaultDate);
  }

  protected isScriptNodePlanned(ivrScriptNode: IvrScriptNode): boolean {

    const startDate = new Date(`${ivrScriptNode.data.startDate}T${ivrScriptNode.data.startTime}`);
    const endDate = new Date(`${ivrScriptNode.data.endDate}T${ivrScriptNode.data.endTime}`);

    return this.dateToDateString(startDate) != this.dateToDateString(this.defaultDate)
      && this.dateToDateString(endDate) != this.dateToDateString(this.defaultEndDate);
  }

  protected toggleScriptNodeEnabled(ivrScriptNode: IvrScriptNode, event: any) {

    const startDate = event.target.checked ? new Date() : this.defaultDate;
    const endDate = event.target.checked ? this.defaultEndDate : this.defaultDate;

    ivrScriptNode.data.startDate = this.dateToDateString(startDate);
    ivrScriptNode.data.startTime = this.dateToTimeString(startDate);
    ivrScriptNode.data.endDate = this.dateToDateString(endDate);
    ivrScriptNode.data.endTime = this.dateToTimeString(endDate);
  }

  protected toggleScriptNodePlanned(ivrScriptNode: IvrScriptNode, event: any) {

    if (!event.target.checked) {

      const startDate = new Date();

      ivrScriptNode.data.startDate = this.dateToDateString(startDate);
      ivrScriptNode.data.startTime = this.dateToTimeString(startDate);
    }

    const endDate = event.target.checked ? new Date(new Date().getTime() + 3600000) : this.defaultEndDate;

    ivrScriptNode.data.endDate = this.dateToDateString(endDate);
    ivrScriptNode.data.endTime = this.dateToTimeString(endDate);
  }

  protected updateScriptNode(ivrScriptNode: IvrScriptNode) {

    if (this.updatingIvrFlowsIds.includes(ivrScriptNode.flowId))
      return;

    this.updatingIvrFlowsIds.push(ivrScriptNode.flowId);

    this.ivrFlowApiService.getIvrFlow(ivrScriptNode.flowId).pipe(
      takeUntilDestroyed(this.destroyRef),
      finalize(() => this.updatingIvrFlowsIds =
        this.updatingIvrFlowsIds.filter(flowId => flowId != ivrScriptNode.flowId)),
      mergeMap(result => {

        if (result.element) {

          const content = JSON.parse(result.element.jsonContent);

          if (ivrScriptNode.id in content['drawflow']['Home']['data']
            && content['drawflow']['Home']['data'][ivrScriptNode.id]['name'] == 'script') {

            content['drawflow']['Home']['data'][ivrScriptNode.id] = {
              ...content['drawflow']['Home']['data'][ivrScriptNode.id],
              data: {
                ...content['drawflow']['Home']['data'][ivrScriptNode.id]['data'],
                startDate: ivrScriptNode.data.startDate,
                startTime: ivrScriptNode.data.startTime,
                endDate: ivrScriptNode.data.endDate,
                endTime: ivrScriptNode.data.endTime
              }
            };

            return this.ivrFlowApiService.updateIvrFlow({ ...result.element, jsonContent: JSON.stringify(content) });
          }
        }

        this.toastService.error(result.error);

        return of(null);
      })
    ).subscribe({
      error: () => this.toastService.error()
    });
  }

  private readonly dateToDateString = (date: Date): string =>
    `${date.getFullYear()}-${(date.getMonth() + 1).toString().padStart(2, '0')}`
    + `-${date.getDate().toString().padStart(2, '0')}`;

  private readonly dateToTimeString = (date: Date): string =>
    `${date.getHours().toString().padStart(2, '0')}`
    + `:${date.getMinutes().toString().padStart(2, '0')}`;
}
