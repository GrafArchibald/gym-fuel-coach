import os
import plistlib
import uuid

def make_health_filter_action(sample_type: str, unit: str, latest_only: bool = False):
    action_uuid = str(uuid.uuid4()).upper()
    templates = [
        {
            "Property": "Type",
            "Operator": 4,
            "Removable": False,
            "Values": {"String": sample_type},
        }
    ]
    if not latest_only:
        templates.append(
            {
                "Property": "Start Date",
                "Operator": 1002,  # is today
                "Removable": True,
                "Values": {},
            }
        )

    params = {
        "UUID": action_uuid,
        "WFHKSampleFilteringUnit": unit,
        "WFContentItemFilter": {
            "Value": {
                "WFActionParameterFilterPrefix": 1,
                "WFActionParameterFilterTemplates": templates,
                "WFContentPredicateBoundedDate": False,
            },
            "WFSerializationType": "WFContentPredicateTableTemplate",
        },
    }

    if latest_only:
        params["WFContentItemSortProperty"] = "Start Date"
        params["WFContentItemSortOrder"] = "Latest First"
        params["WFContentItemLimitEnabled"] = True
        params["WFContentItemLimitNumber"] = 1
    else:
        params["WFHKSampleFilteringGroupBy"] = "Day"

    return action_uuid, {
        "WFWorkflowActionIdentifier": "is.workflow.actions.filter.health.quantity",
        "WFWorkflowActionParameters": params,
    }


def main():
    queries = [
        ("kcal", "Dietary Energy", "kcal", False),
        ("protein", "Protein", "g", False),
        ("carbs", "Carbohydrates", "g", False),
        ("fat", "Total Fat", "g", False),
        ("steps", "Steps", "count", False),
        ("activeKcal", "Active Energy", "kcal", False),
        ("weight", "Weight", "kg", True),
    ]

    actions = []
    # Build WFTextTokenString with object replacement char \ufffc for each variable
    url_str = "gymcoach://sync?"
    attachments = {}

    for idx, (param_name, hk_type, unit, latest_only) in enumerate(queries):
        uid, action = make_health_filter_action(hk_type, unit, latest_only)
        actions.append(action)

        prefix = "" if idx == 0 else "&"
        url_str += f"{prefix}{param_name}="
        pos = len(url_str)
        url_str += "\ufffc"
        attachments[f"{{{pos}, 1}}"] = {
            "Type": "ActionOutput",
            "OutputUUID": uid,
            "OutputName": "Health Samples",
            "Aggrandizements": [
                {
                    "Type": "WFPropertyVariableAggrandizement",
                    "PropertyName": "Value",
                    "PropertyUserInfo": "Value",
                }
            ],
        }

    url_uuid = str(uuid.uuid4()).upper()
    actions.append(
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.url",
            "WFWorkflowActionParameters": {
                "UUID": url_uuid,
                "WFURLActionURL": {
                    "Value": {
                        "string": url_str,
                        "attachmentsByRange": attachments,
                    },
                    "WFSerializationType": "WFTextTokenString",
                },
            },
        }
    )

    actions.append(
        {
            "WFWorkflowActionIdentifier": "is.workflow.actions.openurl",
            "WFWorkflowActionParameters": {
                "WFInput": {
                    "Value": {
                        "OutputUUID": url_uuid,
                        "OutputName": "URL",
                        "Type": "ActionOutput",
                    },
                    "WFSerializationType": "WFTextTokenAttachment",
                }
            },
        }
    )

    shortcut = {
        "WFWorkflowMinimumClientVersionString": "900",
        "WFWorkflowMinimumClientVersion": 900,
        "WFWorkflowIcon": {
            "WFWorkflowIconStartColor": 4282601983,
            "WFWorkflowIconGlyphNumber": 59722,
        },
        "WFWorkflowClientVersion": "2605.0.5",
        "WFWorkflowOutputContentItemClasses": [],
        "WFWorkflowHasOutputFallback": False,
        "WFWorkflowActions": actions,
        "WFWorkflowInputContentItemClasses": [
            "WFAppStoreAppContentItem",
            "WFArticleContentItem",
            "WFContactContentItem",
            "WFDateContentItem",
            "WFEmailAddressContentItem",
            "WFGenericFileContentItem",
            "WFImageContentItem",
            "WFiTunesProductContentItem",
            "WFLocationContentItem",
            "WFDCMapsLinkContentItem",
            "WFAVAssetContentItem",
            "WFPDFContentItem",
            "WFPhoneNumberContentItem",
            "WFRichTextContentItem",
            "WFSafariWebPageContentItem",
            "WFStringContentItem",
            "WFURLContentItem",
        ],
        "WFWorkflowImportQuestions": [],
        "WFWorkflowTypes": ["NCWidget", "WatchKit"],
        "WFQuickActionSurfaces": [],
        "WFWorkflowHasShortcutInputVariables": False,
    }

    out_paths = [
        os.path.join(os.path.dirname(__file__), "..", "widgets", "GymCoach_Sync_unsigned.shortcut"),
        r"C:\Users\ruben\iCloudDrive\Vom-Assistenten\GymCoach_Sync_unsigned.shortcut",
    ]
    for p in out_paths:
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            plistlib.dump(shortcut, f, fmt=plistlib.FMT_BINARY)
        print("Wrote unsigned shortcut:", os.path.abspath(p), os.path.getsize(p), "bytes")


if __name__ == "__main__":
    main()
