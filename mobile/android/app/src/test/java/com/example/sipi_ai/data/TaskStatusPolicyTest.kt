package com.example.sipi_ai.data
import org.junit.Assert.*
import org.junit.Test

class TaskStatusPolicyTest {
    private fun task(status: TaskStatus = TaskStatus.TODO, ids: List<Long> = listOf(Members.ME_ID), raw: String? = null) = Task(
        id=1, projectId=1, number=1, title="Task", description="", status=status, deadlineMillis=1L,
        assigneeId=ids.firstOrNull(), assigneeIds=ids, wireStatus=raw,
    )
    private fun project(role: String = "member", manager: Boolean = false) = Project(
        id=1, key="DEMO", name="Demo", description="", season="", colorIndex=0, ownerId=9,
        memberIds=listOf(Members.ME_ID), currentRole=role, canManageTasks=manager,
    )
    @Test fun overdueTodoMustStartBeforeReview() {
        assertEquals(listOf(TaskStatus.IN_PROGRESS),TaskStatusPolicy.allowed(task(),project()))
        assertEquals(listOf(TaskStatus.REVIEW),TaskStatusPolicy.allowed(task(TaskStatus.IN_PROGRESS),project()))
        assertTrue(TaskStatusPolicy.allowed(task(TaskStatus.REVIEW),project()).isEmpty())
    }
    @Test fun secondAssigneeHasRights() {
        assertEquals(listOf(TaskStatus.REVIEW),TaskStatusPolicy.allowed(task(TaskStatus.IN_PROGRESS,listOf(42,Members.ME_ID)),project()))
        assertTrue(TaskStatusPolicy.allowed(task(TaskStatus.IN_PROGRESS,listOf(42)),project()).isEmpty())
    }
    @Test fun teacherCannotChangeStatusOrClaim() {
        assertTrue(TaskStatusPolicy.allowed(task(),project("teacher")).isEmpty())
        assertFalse(TaskStatusPolicy.canTake(task(ids=emptyList()),project("teacher")))
    }
    @Test fun onlyManagerCanAccept() {
        assertTrue(TaskStatus.DONE in TaskStatusPolicy.allowed(task(TaskStatus.REVIEW),project(manager=true)))
        assertFalse(TaskStatus.DONE in TaskStatusPolicy.allowed(task(TaskStatus.REVIEW),project()))
    }
    @Test fun freeTaskUsesClaim() {
        assertTrue(TaskStatusPolicy.canTake(task(ids=emptyList()),project()))
        assertTrue(TaskStatusPolicy.allowed(task(ids=emptyList()),project()).isEmpty())
    }
    @Test fun customStageAndMissingAccessFailClosed() {
        assertTrue(TaskStatusPolicy.allowed(task(raw="column_22"),project()).isEmpty())
        assertFalse(TaskStatusPolicy.canTake(task(ids=emptyList(),raw="column_22"),project()))
        assertTrue(TaskStatusPolicy.allowed(task(),null).isEmpty())
    }
    @Test fun legacySingleAssigneeRemainsSupported() {
        assertTrue(TaskStatusPolicy.isAssigned(task().copy(assigneeIds=null)))
        assertFalse(TaskStatusPolicy.isAssigned(task().copy(assigneeIds=emptyList())))
    }
}
